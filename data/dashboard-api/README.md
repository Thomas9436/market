# API Dashboard (BFF)

Sert aux onglets du dashboard les agrégats **déjà calculés par Spark** et publiés dans la zone
`consumption` du Lakehouse. Ce service ne possède aucune donnée et ne lit **aucune base** d'un
microservice : il n'a même pas de schéma PostgreSQL.

- **Technologie :** Python FastAPI (image `data/dashboard-api/Dockerfile`)
- **Contrat :** [`contracts/openapi/dashboard.v1.yaml`](../../contracts/openapi/dashboard.v1.yaml)
- **Étape du projet :** 5 (voir le README principal, section « Où en est le projet »)

| Route | Rôles (déclarés au contrat) | Source de la donnée |
|---|---|---|
| `GET /v1/dashboard/summary` | admin, catalog_manager, analyst, logistics | `s3a://consumption/overview/summary.json` |
| `GET /v1/dashboard/overview/orders` | admin, catalog_manager, analyst, logistics | `s3a://consumption/overview/orders-hourly.json` |
| `GET /v1/dashboard/logistics` | admin, analyst, logistics | `s3a://consumption/inventory-current/*.parquet`, publié par le **flux** de stock ([ADR-012](../../docs/adr/ADR-012-stock-temps-reel-watermark.md)) |
| `GET /v1/dashboard/alerts` | admin, catalog_manager, analyst, logistics | `s3a://consumption/overview/stock-alerts.json`, publié par le même flux |
| `GET /v1/dashboard/shop-activity` | admin, catalog_manager, analyst, logistics | `s3a://consumption/overview/shop-activity.json`, publié par le **flux de la boutique** ([ADR-014](../../docs/adr/ADR-014-cas-usage-temps-reel-boutique.md)) |
| `GET /v1/dashboard/stream` | admin, analyst, logistics | `s3a://consumption/overview/stream-health/*.json`, un objet par flux ingéré |
| `GET /v1/dashboard/sales-history` | admin, catalog_manager, analyst, logistics | `s3a://consumption/overview/sales-history.json`, publié par le **batch** (`sales_history.py`) |
| `GET /v1/dashboard/lakehouse` | admin, analyst, logistics | `s3a://consumption/catalog/data-catalog.json` (publié par `data_catalog.py`) et les `_delta_log/` de trois tables (`curated/postgres/stock`, `staging/stock-live`, `raw/order-events`) : 10 dernières versions |
| `GET /v1/dashboard/order-journey?orderRef=ORD-…` | admin, analyst, logistics | `raw/order-events`, `staging/orders-live`, `staging/orders-paid-live` : le journal Delta est **rejoué** (dernier point de contrôle puis `add`/`remove`) pour ne lire que les fichiers actifs, filtrés sur `order_ref` |
| `GET /v1/dashboard/services` | **admin** | **Prometheus** (`up`, débit, 5xx, p95) — avec la suivante, seules routes qui ne lisent pas le Lakehouse |
| `GET /v1/dashboard/services/timeseries?minutes=15` | **admin** | **Prometheus** `query_range` (5 à 60 min) : débit et p95 par service, réponses de Traefik par famille (2xx, 4xx, 429, 5xx), refus du bulkhead, état des circuits |
| `GET /health` · `GET /ready` | publiques | — |

Par la gateway, ces routes sont préfixées `/api` : `GET http://localhost:8080/api/v1/dashboard/logistics`.

## Sécurité : 401 à la gateway, 403 ici

- La gateway applique le middleware `protege` (ForwardAuth) : **401** si le jeton est absent, invalide ou
  expiré, avant que la requête n'atteigne ce service.
- Le service **revérifie** la signature RS256 via la JWKS d'`auth-service`, puis compare les rôles du jeton à
  `x-required-roles` du contrat et rend le **403** lui-même. Il est joignable sur le réseau Docker : les
  en-têtes `X-Auth-*` posés par Traefik ne sont pas une preuve (défense en profondeur, prouvée par
  `python market.py rbac-demo`, étape 3).
- Les droits ne sont **jamais recopiés dans le code** : [`contract.py`](contract.py) les lit dans le contrat
  au démarrage, et le service **refuse de démarrer** si une route servie n'y est pas déclarée (ou l'inverse).
  La CI rejoue cette lecture sans Docker : `bash ci/check-dashboard-contract.sh`.
- Chaque refus 401/403 est écrit dans `ops.app_logs` avec le `sub` et les rôles présentés
  ([`applog.py`](applog.py)). Le rôle PostgreSQL `svc_dashboard` n'a QUE l'`INSERT` sur cette table : il ne
  peut lire aucune donnée métier (invariant vérifié par `python market.py verify`).
- Masquer un onglet n'est pas un contrôle d'accès : le contrôle est le 403 rendu ici. Le front n'affichera
  l'onglet que si le rôle le permet, mais c'est du confort d'affichage, pas de la sécurité.

Preuve, rôle par rôle :

```bash
python market.py rbac-demo      # -> docs/evidence/rbac_dashboard.txt
```

## Deux fraîcheurs, assumées

| Route | Source | Fraîcheur |
|---|---|---|
| `GET /v1/dashboard/summary` | `overview/summary.json` (**batch**, `python market.py lake-run`) | dernier batch |
| `GET /v1/dashboard/alerts`, `GET /v1/dashboard/logistics` | **flux** de stock (`python market.py stream-stock`) | dernier mouvement reçu sur Kafka |
| `GET /v1/dashboard/shop-activity` | **flux** de la boutique (`python market.py stream-clics`) | dernière session **close** — un abandon n'est constatable qu'après 20 min d'inactivité |
| `GET /v1/dashboard/stream` | les trois jobs d'ingestion | dernier passage de chaque flux |
| `GET /v1/dashboard/sales-history` | `overview/sales-history.json` (**batch**) | dernier batch ; la période finit au dernier jour de vente connu du batch |
| `GET /v1/dashboard/lakehouse` | catalogue : dernier `python market.py catalog` ; historique Delta : **l'instant** (journal lu à chaque appel) | catalogue : dernier batch |
| `GET /v1/dashboard/order-journey` | Lakehouse, lu à chaque appel | dernier passage du flux des commandes |
| `GET /v1/dashboard/services` | Prometheus (fenêtre de 5 min) | l'instant |
| `GET /v1/dashboard/services/timeseries` | Prometheus (taux sur 1 min, un point toutes les 15 s au moins) | l'instant |

Le compte de ruptures proches du `summary` peut donc être en retard de un ou deux produits sur celui
des alertes entre deux batchs : c'est attendu, et `generatedAt` le dit dans les deux cas. Après un
`lake-run`, les deux chiffres coïncident.

## 503 plutôt qu'un zéro

Si le relevé n'a pas encore été publié par Spark, l'API répond **503** (`application/problem+json`) au lieu
d'un tableau vide : un graphique à plat ressemble à une vraie mesure, une erreur non.

## Qui consomme cette API

Un seul front : [`ui/shop/`](../../ui/shop/README.md) (ADR-011). Ses **cinq onglets** appellent ces
routes depuis son BFF (`/api/dashboard/...`), avec le jeton de la personne connectée, lu dans un cookie
`httpOnly` — jamais dans `localStorage`, jamais depuis le navigateur.

Les deux pages HTML provisoires (`/overview.html`, `/logistics.html`) et le conteneur `logistics-ui` qui
les servait ont été **supprimés** : les onglets les remplacent.

## Publier les relevés que l'API sert

L'API ne calcule rien : sans relevé publié, elle répond 503. Pour en produire un, lancez les jobs décrits
dans [`data/streaming/spark-jobs/README.md`](../streaming/spark-jobs/README.md) :

- `overview_summary.py` (dans le batch, lancé par `python market.py lake-run`) écrit
  `s3a://consumption/overview/summary.json` : ventes du jour, santé du stock, entrepôts saturés.
- `sales_history.py` (dans le même batch) écrit `s3a://consumption/overview/sales-history.json` :
  les 30 derniers jours de ventes et les 30 d'avant, depuis les agrégats déjà rapprochés de
  PostgreSQL. Il s'arrête si le chiffre d'affaires par jour et par canal divergent.
- `orders_stream_overview.py` écrit `s3a://consumption/overview/orders-hourly.json` (onglet Vue
  d'ensemble) : relevé **recalculé** depuis le registre des commandes vues dans Kafka, puis rapproché
  de PostgreSQL. Une commande : `python market.py stream-orders`.
- le flux logistique écrit `s3a://consumption/inventory-current/` (onglet Logistique) — une commande :

  ```bash
  python market.py lake-run      # socle batch (une fois)
  python market.py stream-stock  # mouvements de stock publiés sur Kafka
  ```

Puis `docker compose up -d --build dashboard-api gateway shop`.

## Ce que l'API publie sur elle-même

| Chemin | Contenu | Qui le lit |
|---|---|---|
| `/health`, `/ready` | sondes, hors contrat | Docker, Prometheus |
| `/metrics` | **mêmes noms de métriques que les services Node** (`http_request_duration_seconds`, `auth_denied_total`), pour qu'une requête Grafana écrite une fois couvre les six services | Prometheus |
| `/metrics` | plus la jauge **`market_releve_age_seconds{releve="..."}`** : l'âge du relevé servi, d'après son `generated_at`. C'est la seule mesure qui distingue un chiffre du moment d'un souvenir — un job de flux arrêté ne provoque aucune erreur HTTP, l'API continue de servir le dernier relevé publié. Quand le relevé est une liste, la jauge garde l'horodatage **le plus ancien** : faire la moyenne masquerait justement le flux arrêté. Deux règles Prometheus s'en servent (`ReleveDeFluxPerime` > 1 h, `ReleveBatchPerime` > 24 h) et les onglets affichent la même fraîcheur en pastille | Prometheus, dashboard |

Le BFF envoie aussi ses **traces OpenTelemetry** au collecteur ([`tracing.py`](tracing.py), ADR-007).
Le client MinIO passant par `urllib3`, chaque **lecture d'objet du lac devient un span fils** : quand
un écran est lent, la trace dit si le temps part dans le Lakehouse ou ailleurs. Rien n'est tracé si
`OTEL_ENABLED=false` — une brique d'observabilité ne doit pas empêcher de servir un écran.
