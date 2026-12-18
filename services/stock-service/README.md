# `stock-service` — API Stock

API REST des **entrepôts, des quantités et des réservations de la saga**.
Données : PostgreSQL, schéma **`inventory`**, rôle SQL **`svc_inventory`**.

> **Nom du dossier ≠ nom du schéma.** L'arborescence imposée dit `stock-service`, mais le schéma
> PostgreSQL et son rôle gardent leurs noms d'origine (`inventory`, `svc_inventory`), et les routes
> restent `/v1/inventory`. Rien n'a été renommé côté base.

- **Contrat (écrit avant le code) :** [`../../contracts/openapi/stock.v1.yaml`](../../contracts/openapi/stock.v1.yaml)
- **Technologie :** Node.js 22 + TypeScript strict + Fastify ([ADR-008](../../docs/adr/ADR-008-nodejs-services.md))
- **Étape du projet :** 3 ✅ (ce service) — voir le README principal

## Ce que fait ce service

| Route | Rôles | Comportement notable |
|---|---|---|
| `GET /v1/warehouses` | admin, analyst, logistics | Taux de remplissage via la vue `v_warehouse_fill` (même chiffre que Spark) |
| `GET /v1/inventory/{productId}` | + catalog_manager, service_account | Total + détail par entrepôt ; `ETag` = version si un seul entrepôt |
| `GET /v1/inventory/low-stock` | admin, catalog_manager, analyst, logistics | Utilise l'index **partiel** `idx_stock_low` |
| `PUT /v1/inventory/{productId}` | admin, logistics, service_account | **Verrou optimiste** : `If-Match` obligatoire → **428** si absent, **412** si obsolète |
| `POST /v1/inventory` | admin, service_account | Création de ligne, **idempotente** (200 si rejeu identique) |
| `DELETE /v1/inventory/{productId}` | admin, service_account | **409** dès qu'il existe un historique : on archive, on n'efface pas |
| `POST /v1/inventory/reservations` | admin, service_account | **Tout ou rien** dans une transaction, **idempotent**, 409 si stock insuffisant |
| `POST …/{orderId}/release` | admin, service_account | **Compensation** de la saga, idempotente |
| `POST …/{orderId}/consume` | admin, logistics, service_account | Expédition : mouvement `SALE` journalisé |
| `GET /health` · `/ready` · `/metrics` · `/docs` | publiques | Sondes, métriques Prometheus, Swagger UI |

Les rôles ne sont **pas** écrits dans le code : ils viennent de l'extension `x-required-roles` du contrat,
lue au démarrage par [`src/security/requireRole.ts`](src/security/requireRole.ts).

## Publication des mouvements de stock (relais de l'outbox)

Chaque mouvement (réservation, libération, consommation, réapprovisionnement, ajustement) écrit un
événement `stock_changed` dans **`inventory.outbox`**, *dans la transaction qui bouge le stock* :
transaction annulée (verrou optimiste perdu, stock insuffisant) = aucun événement, événement présent =
mouvement réellement enregistré. Il n'existe pas de « commit » commun à PostgreSQL et à Kafka, donc on
ne publie jamais directement depuis la règle métier.

Une boucle ([`src/services/outboxRelay.service.ts`](src/services/outboxRelay.service.ts)) tourne toutes
les secondes :

```
verrouille un lot    SELECT ... WHERE published_at IS NULL ORDER BY seq
                     FOR UPDATE SKIP LOCKED      (plusieurs conteneurs ne se marchent pas dessus)
publie               market.stock.events, clé = warehouse_id, producteur idempotent, acks=-1
marque publié        UPDATE ... SET published_at = now()    (même transaction que le verrou)
```

Points à connaître :

- **clé de partition = l'entrepôt** (`aggregate_id`), pas le produit : tous les mouvements d'un même
  entrepôt restent ordonnés, donc un taux de remplissage recalculé en aval ne part jamais à l'envers.
- **publication en échec → rien n'est marqué** : les événements repartent au tour suivant. Kafka
  injoignable n'empêche pas de réserver du stock, cela retarde seulement le dashboard.
- **livraison « au moins une fois »** : un doublon est possible si le `COMMIT` échoue après une
  publication réussie ; le consommateur déduplique sur `event_id`
  ([ADR-006](../../docs/adr/ADR-006-kafka-outbox-evenements.md)).
- `occurred_at` vaut `created_at` (heure du mouvement), pas l'heure de publication : les fenêtres et le
  watermark Spark restent justes même si le relais a du retard.
- la charge utile porte l'**état après mouvement** (`quantity`, `reserved`, `available`) en plus du
  `quantity_delta` : un consommateur peut recalculer un stock courant sans rejouer tout l'historique.
  Elle est construite en un seul endroit, [`src/services/stockEvents.ts`](src/services/stockEvents.ts).
- métriques : `outbox_events_published_total`, `outbox_publish_errors_total`, `outbox_pending_events`,
  `outbox_relay_duration_seconds`. **`outbox_pending_events` qui monte sans redescendre est l'alerte.**

Contrat du message : [`contracts/events/stock_changed.json`](../../contracts/events/stock_changed.json),
vérifié par `npm run test:events` (stage « contrats » de la CI). Preuve de bout en bout :

```bash
python market.py events market.stock.events      # lit le topic depuis le début
```

## Architecture interne (imposée, identique dans tous les services)

```
src/
├── controllers/    routes fines : lit la requête, appelle un service, répond. Aucun SQL, aucune règle.
│                   `index.ts` = table operationId -> fonction, lue par fastify-openapi-glue.
├── services/       les règles : saga, idempotence, verrou optimiste, allocation des entrepôts.
├── repositories/   SEUL endroit avec du SQL (paramétré) et les transactions.
├── entities/       types qui reflètent les tables (snake_case, types SQL).
├── dto/            ce que l'API reçoit et renvoie (camelCase, aligné sur le contrat).
├── clients/        vide ici : ce service n'appelle personne (voir son README).
├── resolvers/      non utilisé : service REST (voir son README).
├── security/       vérification du JWT (JWKS) + requireRole() lu dans le contrat.
├── config/         env (zod), pool PostgreSQL, logger pino, métriques, traces, chargement du contrat.
├── exceptions/     erreurs métier + gestionnaire global -> application/problem+json (RFC 9457).
├── app.ts          assemblage de Fastify (validation Ajv 2020-12, droits, routes, Swagger).
└── index.ts        démarrage et arrêt propre (SIGTERM).
```

Sens des dépendances : **controllers → services → repositories**. Jamais l'inverse.

## Quatre garanties, et qui les tient

| Garantie | Tenue par | Preuve |
|---|---|---|
| Pas de survente | **PostgreSQL** : `CHECK (reserved <= quantity)`, `quantity >= 0` | test « deux réservations simultanées sur la dernière unité » |
| Réservation idempotente | **PostgreSQL** : `UNIQUE (order_id, product_id, warehouse_id)` + `ON CONFLICT DO NOTHING` | test « rejouée → 200, une seule réservation » |
| Tout ou rien | une seule transaction + `SELECT … FOR UPDATE` | test « une ligne manque → 0 réservation » |
| Pas d'écrasement concurrent | verrou optimiste `version` + `If-Match` | test « version obsolète → 412, rien modifié » |

Rien de tout cela ne repose sur une simple vérification applicative : si le code avait un bug, la base
refuserait quand même l'incohérence.

## Lancer en local

Le service tourne normalement avec toute la plateforme (`python market.py up`). Pour le lancer seul, hors conteneur :

```bash
cd services/stock-service
npm install

# variables minimales (le mot de passe vient de .env, généré par `python market.py env`)
export POSTGRES_HOST=127.0.0.1
export PG_SVC_INVENTORY_PASSWORD="$(grep '^PG_SVC_INVENTORY_PASSWORD=' ../../.env | cut -d= -f2)"
export OPENAPI_CONTRACT=../../contracts/openapi/stock.v1.yaml
export AUTH_DISABLED=true          # développement seulement ; interdit si NODE_ENV=production

npm run dev                        # http://localhost:3000/docs
```

Image Docker (le contexte de build est la **racine du dépôt**, le service a besoin de son contrat) :

```bash
docker build -f services/stock-service/Dockerfile -t market/stock-service:dev .
```

## Tests

```bash
npm run test:unit          # fonctions pures : allocation, config, contrat (aucune base)
npm run test:events        # conformité des événements au contrat + mécanique du relais (aucune base)
python market.py test-integration stock   # depuis la racine : copie jetable de la base (market_test)
npm test                   # tout
```

Les tests d'intégration utilisent `app.inject()` (aucun port ouvert) et **valident chaque réponse contre
le contrat** ([`test/integration/validator.ts`](test/integration/validator.ts)) : un champ en trop, un type
faux ou un champ requis oublié fait échouer le test, même si le code HTTP est bon.

Ils écrivent dans la vraie base, dans des plages réservées (`order_id >= 995000000`, produits dont les identifiants sont compris entre `99900` et `99999`),
et nettoient derrière eux. `python market.py verify` doit rester au vert après.

## Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `PG_SVC_INVENTORY_PASSWORD` | — (**obligatoire**) | Mot de passe du rôle `svc_inventory` |
| `POSTGRES_HOST` / `POSTGRES_PORT` / `POSTGRES_DB` | `postgres` / `5432` / `market` | Connexion |
| `PG_POOL_MAX` | `8` | Taille du pool (bornée : le rôle SQL a une `CONNECTION LIMIT`) |
| `PG_STATEMENT_TIMEOUT_MS` | `5000` | Coupe une requête qui part en vrille |
| `OPENAPI_CONTRACT` | `/app/contracts/openapi/stock.v1.yaml` | Contrat chargé au démarrage |
| `JWKS_URL` | — | JWKS d'`auth-service` (mode normal) |
| `JWT_PUBLIC_KEY` / `JWT_PUBLIC_KEY_PATH` | — | Clé publique locale (tests, avant l'étape 4) |
| `AUTH_DISABLED` | `false` | Développement seulement ; **refusé** si `NODE_ENV=production` |
| `RESERVATION_TTL_MINUTES` | `15` | Expiration d'une réservation `RESERVED` |
| `LOG_LEVEL`, `OTEL_ENABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT` | `info`, `false`, — | Observabilité |
| `KAFKA_ENABLED` | `false` | Démarre le relais de l'outbox. `true` dans `docker-compose.yml`, `false` pour les tests |
| `KAFKA_BROKERS` / `KAFKA_TOPIC_STOCK` | `kafka:9092` / `market.stock.events` | Broker et topic de publication |
| `OUTBOX_RELAY_INTERVAL_MS` / `OUTBOX_RELAY_BATCH_SIZE` | `1000` / `100` | Fréquence et taille des lots du relais |

La configuration est validée par zod **au démarrage** : une variable manquante ou absurde empêche le
service de démarrer, avec un message explicite. Les booléens sont lus strictement — `AUTH_DISABLED=false`
vaut bien *faux* (`z.coerce.boolean()` aurait donné *vrai*, ce qui aurait coupé l'authentification).

## Points à connaître avant de reprendre ce code

1. **`DELETE /v1/inventory/{productId}` réussit rarement, et c'est voulu.** `inventory.stock_movements`
   référence `inventory.stock` **sans `ON DELETE CASCADE`**, et `svc_inventory` n'a pas le droit de
   supprimer un mouvement. Dès qu'un produit a bougé (y compris le `INITIAL_LOAD` écrit à la création),
   la suppression renvoie **409** : on archive côté catalogue.
2. **`If-Match` est déclaré `required: false` dans le contrat** alors qu'il est obligatoire. Sans cela, son
   absence donnerait un 400 de validation au lieu du **428** attendu (RFC 6585).
3. **`release` n'écrit aucun mouvement de stock** : rendre une réservation ne déplace aucune marchandise
   (seul `reserved` baisse). La base l'interdirait d'ailleurs (`CHECK delta <> 0`).
4. Les réservations sont prises **par `productId` trié** : deux commandes concurrentes verrouillent dans le
   même ordre, donc pas d'interblocage.
