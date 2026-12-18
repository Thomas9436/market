# CLAUDE.md — Contexte du projet Market

Ce fichier donne à Claude Code le contexte complet du projet. **Lis-le en entier avant toute modification.**
Langue du projet : **français** (code commenté en français, docs, messages, README). Les identifiants de code
(variables, tables, routes) restent en anglais.

---

## 1. Le projet en bref

Projet final du **Mastère Spécialisé Data & Generative AI Engineering** (Bloc 1 — Fondations techniques).
On construit en équipe une **plateforme data end-to-end** pour **Market**, un e-commerçant fictif, puis on la
défend devant un jury (démo live 20-30 min + questions contradictoires).

L'application Market a **5 onglets** :

| Onglet | Ce que l'écran montre | Derrière | Volets |
|---|---|---|---|
| 1. Vue d'ensemble | Chiffres du jour (commandes, CA, panier moyen, taux de rupture), commandes par heure, produits bientôt en rupture, **alertes en direct** | Kafka → Spark Streaming (fenêtres) → API ; stock lu via l'API Stock | 4, 3, 1 |
| 2. Commandes | Commandes récentes (référence, client, montant, date, statut) | PostgreSQL `orders`, API REST, saga | 1, 3 |
| 3. Catalogue | Fiches produits avec caractéristiques variables + formulaire de création/modification | MongoDB, API GraphQL (CRUD) | 1, 3 |
| 4. Logistique | Entrepôts, taux de remplissage (stock ÷ capacité), alerte > 90 % | Kafka → Data Lake (4 zones, Delta) → Spark | 2, 4 |
| 5. Observabilité | Santé de chaque service : latence, erreurs/débit, statut OK/dégradé | Prometheus, Grafana, OpenTelemetry | 3 |

**Le jury vérifie que tout ce qui s'affiche vient des vraies bases, API et flux Kafka — jamais de chiffres
écrits à la main.**

Documents de référence (fournis par le prof, dans le projet claude.ai, pas dans le dépôt) :
`Projet_final_Market.docx` (cahier des charges), `Market.pptx` (ce qu'il faut faire onglet par onglet),
`market-dashboard-reactif.html` (maquette à **améliorer**, pas à copier).

---

## 2. Consignes impératives (prof + équipe)

1. **Tout en local**, rien de déployé. Tout démarre avec **une seule commande** expliquée dans le README :
   `python market.py up` (Docker Compose). Kubernetes = cible de production décrite dans le dossier uniquement.
2. **Aucun mot de passe dans le code ni dans Git.** Source unique : `secrets/SECRETS.md` (ignoré par Git) →
   converti en `.env` par `python market.py env`. Pour ajouter un secret : l'ajouter dans
   `secrets/SECRETS.example.md` avec la valeur `__GENERATE__`, puis l'utiliser via variable d'environnement.
3. **Apache Spark** pour le streaming et les transformations. **Ne jamais utiliser Apache Flink** (consigne orale du prof).
4. **Kafka** est obligatoire pour le temps réel. **RabbitMQ** est autorisé en complément (bonus).
5. **Catalogue = MongoDB** : tout ce qui concerne les produits est dans MongoDB.
6. **Batch en PySpark** (`data/batch/spark/`), même moteur que le streaming ; mots de passe lus depuis
   `.env`. La consigne d'origine demandait **Java Spring Batch** : écart assumé et motivé par
   [ADR-010](docs/adr/ADR-010-pyspark-pour-le-batch.md). **Décision définitive de l'équipe**, on ne
   revient pas dessus.
7. **Grafana** pour l'observabilité (métriques, monitoring, alertes).
8. **Rôles et permissions** gérés finement sur chaque service ; le dashboard n'affiche **que ce que le rôle
   connecté peut voir** (et le serveur revérifie toujours : 401 / 403).
9. Auth : **`auth-service` maison** (JWT RS256, 15 min) — **pas de Keycloak**, décision définitive
   ([ADR-005](docs/adr/ADR-005-traefik-gateway.md)) ; API gateway : **Traefik**.
10. **Données générées par nous**, en respectant les schémas/tables du sujet (on peut ajouter/modifier des colonnes).
11. **API documentées** : OpenAPI/Swagger (REST) et schéma GraphQL, **contract-first** (contrat écrit avant le
   code), versionnées (`/v1`). Tous les contrats sont dans `contracts/` (`openapi/`, `graphql/`, `events/`).
12. **ADR** (fiche de décision) pour chaque choix important, au moins une par volet.
13. Bonus encouragés **s'ils ne retardent pas le projet** ; toujours raisonner en **architecte data expert**.
14. Livrables finaux : dépôt de code + **README très détaillé et simple** + **dossier technique 15-25 pages** +
    **préparation de la soutenance**.
15. En cas de doute sur une exigence : **le signaler à l'utilisateur** (il pose la question au prof), ne pas deviner.

---

## 3. Les 4 volets du sujet (ce qui sera évalué)

**Volet 1 — Stockage SQL & NoSQL** : ADR par base ; index + `EXPLAIN` avant/après ; partitionnement (commandes
par date) ; sauvegarde **et restauration testée** ; FK et `CHECK` sur quantités/montants ; commande enregistrée
en entier ou pas du tout ; **un schéma PostgreSQL + un rôle par service**, un service ne lit jamais les tables d'un autre.

**Volet 2 — Data Lake & Lakehouse** : MinIO (pas un dossier local) ; zones **raw / staging / curated /
consumption** et règles de passage ; **Delta Lake** (historique, **time-travel** démontré) ; **Spark** pour
transformer ; qualité automatique (vides, doublons, valeurs aberrantes, lignes en erreur mises de côté) ;
**catalogue de données** (origine, responsable, date de mise à jour) ; **email client remplacé par un code dès staging** ;
ingestion **batch et streaming**.

**Volet 3 — Plateforme & API** : ≥ 3 microservices avec leurs propres données ; ≥ 1 API REST + 1 API GraphQL
contract-first et versionnées ; API gateway (auth + limitation de débit) ; timeout, retry, **circuit breaker
(montré ouvert)**, bulkhead ; **saga** (stock rendu si paiement refusé) ; **idempotence** ; Prometheus, Grafana,
traces OpenTelemetry, logs lisibles ; services lancés par docker-compose.

**Volet 4 — Temps réel** : Spark Structured Streaming lit Kafka ; fenêtres + état + **watermark** ;
**checkpoint** (redémarre sans perte ni doublon, **démontré par un arrêt en direct**) ; **exactly-once** (ou
niveau justifié) ; ≥ 1 cas d'usage (rupture proche / pic de fraude / panier abandonné) visible dans le
dashboard ; suivi du flux (messages/s, **lag**, erreurs).

**Transverse** : tests automatiques à chaque commit (CI) ; API qui exigent une identification.

### Auth et rôles (RBAC)

JWT **RS256** signé par `auth-service` contenant `sub`, `roles`, `exp` (aucune donnée sensible) ;
**401** = pas de jeton / jeton invalide ou expiré (filtré à la gateway par **ForwardAuth** vers
`GET /v1/auth/verify`, puis revérifié dans le service), **403** = rôle insuffisant (décidé **dans** chaque
service, y compris **par requête/mutation GraphQL**). Chaque refus 401/403 est logué dans `ops.app_logs`
(date, utilisateur, action).

**La matrice ci-dessous est générée depuis les contrats, elle ne se modifie pas à la main.**
L'extension `x-required-roles` de chaque opération OpenAPI est la **source unique** : `src/security/requireRole()`
la lit dans le contrat au démarrage, et la CI échoue si ce tableau et les contrats divergent.

```bash
bash ci/check-contracts-rbac.sh           # vérifie (dans le pipeline, stage « contrats »)
bash ci/check-contracts-rbac.sh --print   # régénère la matrice à recoller entre les repères
```

Un tableau vide = route **publique** (`security: []` explicite dans le contrat) : connexion, JWKS,
ForwardAuth, sondes. `GET /docs` (Swagger UI) n'apparaît pas : il est servi par un plugin Fastify, hors
contrat, et n'est exposé qu'en local.

<!-- RBAC:START -->
| Service | operationId | Route | Rôles autorisés |
|---|---|---|---|
| `auth` | `login` | `POST /v1/auth/login` | — *(publique)* |
| `auth` | `refreshToken` | `POST /v1/auth/refresh` | — *(publique)* |
| `auth` | `logout` | `POST /v1/auth/logout` | — *(publique)* |
| `auth` | `issueServiceToken` | `POST /v1/auth/token` | — *(publique)* |
| `auth` | `getJwks` | `GET /.well-known/jwks.json` | — *(publique)* |
| `auth` | `verifyToken` | `GET /v1/auth/verify` | — *(publique)* |
| `auth` | `getMe` | `GET /v1/me` | admin, catalog_manager, analyst, logistics, service_account |
| `auth` | `createUser` | `POST /v1/admin/users` | admin |
| `auth` | `grantRoles` | `POST /v1/admin/roles` | admin |
| `auth` | `getHealth` | `GET /health` | — *(publique)* |
| `auth` | `getReady` | `GET /ready` | — *(publique)* |
| `dashboard` | `getDashboardSummary` | `GET /v1/dashboard/summary` | admin, catalog_manager, analyst, logistics |
| `dashboard` | `getOverviewOrders` | `GET /v1/dashboard/overview/orders` | admin, catalog_manager, analyst, logistics |
| `dashboard` | `getLogisticsFill` | `GET /v1/dashboard/logistics` | admin, analyst, logistics |
| `dashboard` | `getStockAlerts` | `GET /v1/dashboard/alerts` | admin, catalog_manager, analyst, logistics |
| `dashboard` | `getShopActivity` | `GET /v1/dashboard/shop-activity` | admin, catalog_manager, analyst, logistics |
| `dashboard` | `getStreamHealth` | `GET /v1/dashboard/stream` | admin, analyst, logistics |
| `dashboard` | `getServicesHealth` | `GET /v1/dashboard/services` | admin |
| `dashboard` | `getSalesHistory` | `GET /v1/dashboard/sales-history` | admin, catalog_manager, analyst, logistics |
| `dashboard` | `getLakehouse` | `GET /v1/dashboard/lakehouse` | admin, analyst, logistics |
| `dashboard` | `getOrderJourney` | `GET /v1/dashboard/order-journey` | admin, analyst, logistics |
| `dashboard` | `getServicesTimeseries` | `GET /v1/dashboard/services/timeseries` | admin |
| `dashboard` | `getHealth` | `GET /health` | — *(publique)* |
| `dashboard` | `getReady` | `GET /ready` | — *(publique)* |
| `orders` | `listOrders` | `GET /v1/orders` | admin, analyst, logistics, service_account |
| `orders` | `createOrder` | `POST /v1/orders` | admin, service_account |
| `orders` | `getOrder` | `GET /v1/orders/{orderRef}` | admin, analyst, logistics, service_account |
| `orders` | `getHealth` | `GET /health` | — *(publique)* |
| `orders` | `getReady` | `GET /ready` | — *(publique)* |
| `payment` | `listPayments` | `GET /v1/payments` | admin, service_account |
| `payment` | `createPayment` | `POST /v1/payments` | admin, service_account |
| `payment` | `getPayment` | `GET /v1/payments/{paymentId}` | admin, service_account |
| `payment` | `refundPayment` | `POST /v1/payments/{paymentId}/refund` | admin, service_account |
| `payment` | `getHealth` | `GET /health` | — *(publique)* |
| `payment` | `getReady` | `GET /ready` | — *(publique)* |
| `stock` | `listWarehouses` | `GET /v1/warehouses` | admin, analyst, logistics |
| `stock` | `createInventoryLine` | `POST /v1/inventory` | admin, service_account |
| `stock` | `listLowStock` | `GET /v1/inventory/low-stock` | admin, catalog_manager, analyst, logistics |
| `stock` | `getInventory` | `GET /v1/inventory/{productId}` | admin, catalog_manager, analyst, logistics, service_account |
| `stock` | `updateInventory` | `PUT /v1/inventory/{productId}` | admin, logistics, service_account |
| `stock` | `deleteInventoryLine` | `DELETE /v1/inventory/{productId}` | admin, service_account |
| `stock` | `createReservation` | `POST /v1/inventory/reservations` | admin, service_account |
| `stock` | `releaseReservation` | `POST /v1/inventory/reservations/{orderId}/release` | admin, service_account |
| `stock` | `consumeReservation` | `POST /v1/inventory/reservations/{orderId}/consume` | admin, logistics, service_account |
| `stock` | `getHealth` | `GET /health` | — *(publique)* |
| `stock` | `getReady` | `GET /ready` | — *(publique)* |
<!-- RBAC:END -->

Choix de moindre privilège à connaître (ils vont au-delà du tableau d'origine du sujet) :

- **`analyst` ne lit aucun paiement** : donnée financière réservée à `admin` et aux comptes techniques.
  Les analystes voient les agrégats du dashboard, jamais les paiements unitaires.
- **Création et suppression d'une ligne de stock : `admin` + `service_account` seulement.** C'est
  `catalog-service` qui appelle le Stock avec son jeton technique quand un produit est créé ; un
  `catalog_manager` agit sur le catalogue, pas sur le Stock en direct.
- `catalog_manager` **lit** les stocks (c'est dans la description de son rôle) mais n'écrit pas.
- `GET /v1/warehouses` refuse `catalog_manager` **et** `service_account`, conformément au sujet.
- `logistics` peut **consommer** une réservation (expédition) mais pas en créer ni en libérer : réserver
  et rendre du stock appartient à la saga.

**API GraphQL du catalogue** : mêmes règles, déclarées par la directive `@requireRoles` de
[`contracts/graphql/catalog.graphql`](contracts/graphql/catalog.graphql) et lues par
`src/security/requireRoles.ts`. Le contrôle est fait **par requête et par mutation**, et ce tableau est
généré par la même commande que celui du dessus.

<!-- RBAC-GQL:START -->
| Type | Champ | Rôles autorisés |
|---|---|---|
| `query` | `product` | admin, catalog_manager, analyst, logistics, service_account |
| `query` | `products` | admin, catalog_manager, analyst, logistics, service_account |
| `query` | `searchProducts` | admin, catalog_manager, analyst, logistics, service_account |
| `query` | `categories` | admin, catalog_manager, analyst, logistics |
| `query` | `health` | — *(publique)* |
| `mutation` | `createProduct` | admin, catalog_manager |
| `mutation` | `updateProduct` | admin, catalog_manager |
| `mutation` | `archiveProduct` | admin, catalog_manager |
| `mutation` | `deleteProduct` | admin |
<!-- RBAC-GQL:END -->

Choix du catalogue à connaître : `service_account` **lit** le catalogue (la saga des commandes a besoin
des prix) mais n'écrit jamais ; il ne voit pas non plus `categories`, qui sert au dashboard. La
**suppression définitive est réservée à `admin`**, et elle est refusée par le Stock si le produit a un
historique : la voie normale est `archiveProduct` (`status = inactive`).

Choix du dashboard à connaître : `service_account` **n'a accès à aucun** agrégat du dashboard (ce sont des
écrans pour des humains), et `catalog_manager` voit la vue d'ensemble mais **pas la logistique**, comme pour
`GET /v1/warehouses`. Le BFF est en Python : il lit les mêmes `x-required-roles` dans
[`contracts/openapi/dashboard.v1.yaml`](contracts/openapi/dashboard.v1.yaml)
(`data/dashboard-api/security.py`), et **refuse de démarrer** si une route servie n'est pas déclarée au
contrat. Preuve reproductible, rôle par rôle : `python market.py rbac-demo`.

---

## 4. Architecture

```
Site e-commerce (client)        Dashboard data (5 onglets selon le rôle)
      └───────────────┬───────────────┘
   gateway/ = Traefik (JWT 401, rate limit) ── auth-service (login, JWT RS256, rôles)
      │
 ┌────┼─────────────┬──────────────┬───────────────┐
orders-service     stock-service      payment-service    catalog-service   dashboard-api
 (REST, saga)       (REST, schéma      (REST, schéma      (GraphQL)         (REST, BFF,
                     `inventory`)       `payments`)                          dans data/)
   │ appelle Catalogue, Stock, Paiement
   ▼
PostgreSQL (orders · inventory · payments · auth · ops)      MongoDB (catalog.products)
   │ outbox                                                    
   ▼
 Kafka ◄── event-producer (clics, paniers, commandes)
   │
 Spark Structured Streaming ──► dashboard-api (chiffres du jour, alertes)
   │                         └─► RabbitMQ (bonus : actions déclenchées par alertes)
   ▼
 MinIO + Delta Lake : raw → staging → curated → consumption  ◄── batch PySpark (export PG)
 
 Prometheus ◄── métriques de tous les services ──► Grafana ; OpenTelemetry → traces
```

### Les 4 microservices du sujet

| Service | Rôle | Données | Appelle |
|---|---|---|---|
| Commandes | Crée/lit les commandes, **orchestre la saga** | PostgreSQL `orders` | Catalogue, Stock, Paiement |
| Stock | Quantités, entrepôts, réserve/rend du stock | PostgreSQL `inventory` | — |
| Paiement | Encaisse ; **refuse au-dessus de 200 €** | PostgreSQL `payments` | — |
| Catalogue | Produits, prix, caractéristiques | MongoDB `catalog` | (Stock à la création d'un produit) |

Règles : un serveur PostgreSQL, **un schéma + un rôle par service** ; **pas de FK ni de jointure entre
services** (`product_id`, `order_id`, `warehouse_id` sont des **liens logiques vérifiés par le code via l'API**) ;
prix **en centimes** (entiers) dans les deux bases ; produit déjà commandé → **archivé** (`status = inactive`),
jamais supprimé.

### Choix technologiques (et pourquoi)

| Besoin | Choix | Raison | ADR |
|---|---|---|---|
| Commandes, stock, paiement | PostgreSQL 16 | ACID, contraintes, cohérence forte (C de CAP) | 001 ✅ |
| Environnement + secrets | Docker Compose + `SECRETS.md` → `.env` | Une commande, reproductible, aucun secret dans Git | 002 ✅ |
| Catalogue | MongoDB 8 + **Apollo Server** (GraphQL) | Caractéristiques différentes par catégorie (schéma souple) ; Apollo = GraphQL de référence en Node | **003 ✅** |
| Data Lake | MinIO + Delta Lake, 4 zones aux règles contrôlées | S3 local ; écritures atomiques (l'API ne voit jamais une table à moitié écrite), historique et time-travel, `MERGE` idempotent | **004 ✅** |
| Auth + gateway | **`auth-service` maison (JWT RS256) + Traefik** (ForwardAuth) ; **pas de Keycloak** | Réutilise la route `/v1/auth/verify` déjà testée ; routage Docker, middlewares, métriques | **005 ✅** |
| Temps réel | Kafka (KRaft) + Spark Structured Streaming ; publication par **motif outbox** | Journal rejouable ; pas de « commit » commun à PostgreSQL et Kafka, donc l'événement est écrit dans la transaction puis relayé | **006 ✅** |
| Stock courant en direct | Socle batch + flux, **watermark `occurred_at`**, dédup **`event_id`** | Un message porte l'état d'un seul couple produit/entrepôt : le flux seul ne connaît pas les produits qui n'ont pas bougé | **012 ✅** |
| Commandes par heure à l'écran | **Registre dédoublonné** (`staging/orders-live/`) puis relevé **recalculé**, rapproché de PostgreSQL | Additionner des compteurs n'est pas rejouable ; un registre en insertion seule rend le rejeu sans effet, et l'écart avec la base est bloquant | **013 ✅** |
| Panier abandonné et pic de fraude | **Fenêtre de session** (20 min) pour l'abandon, **fenêtre glissante par client** (15 min, 3 refus) pour la fraude | Un abandon est une *absence* d'événement : seule une fenêtre de session peut la constater. Une fenêtre fixe couperait une rafale de refus en deux | **014 ✅** |
| Observabilité | Prometheus + Grafana + OpenTelemetry (collecteur + Tempo) | Standard, provisionnable (tout en fichiers versionnés) ; la trace commence à la gateway, donc elle est complète | **007 ✅** |
| Services (API REST) | **Node.js 22 + TypeScript + Fastify** ; contrat chargé au démarrage par `fastify-openapi-glue` | Contract-first réellement appliqué (validation entrée/sortie), empreinte mémoire faible, même langage que le futur GraphQL et le dashboard | **008 ✅** |
| Batch | **PySpark** (`data/batch/spark/`) | Un seul moteur pour batch et streaming ; écriture Delta native (écart à la consigne, assumé) | **009 ✅** |

---

## 5. Carte du dépôt — rôle de chaque dossier

**L'arborescence ci-dessous est imposée par le professeur : c'est la base obligatoire du dépôt, ne pas la
réorganiser.** Chaque dossier contient un `README.md` qui décrit son contenu prévu (à remplacer par un vrai
README quand le dossier est implémenté).

```
market/
├── contracts/     openapi/ · graphql/ · events/      (écrits AVANT le code, rien d'exécutable)
├── services/      orders-service · stock-service · payment-service · catalog-service · auth-service
├── data/          postgres · mongodb · kafka · spark · rabbitmq · minio · streaming/ · lakehouse/
│                  batch/spark · dashboard-api · generator · seed · pgadmin
├── gateway/       Traefik (seule entrée ; 401)
├── observability/ prometheus · grafana · otel-collector
├── ui/            shop/ (site e-commerce, Next.js) · dashboard/ (5 onglets) — SEULEMENT la gateway
├── ci/            setup.sh · build.sh · test.sh · teardown.sh · tests/e2e · tests/load
├── docs/          adr · data-model · architecture · dossier-technique · soutenance · evidence
├── docker-compose.yml · .env.example · README.md
└── .gitlab-ci.yml  +  (équipe) market.py · Makefile · CLAUDE.md · secrets/ · backups/
```

**Pièges de nommage à ne jamais oublier :**
- `stock-service` → schéma PostgreSQL **`inventory`**, rôle `svc_inventory`, routes `/v1/inventory`.
- `payment-service` → schéma **`payments`**, rôle `svc_payments`, routes `/v1/payments`.
  Les schémas et rôles SQL **n'ont pas été renommés** ; ne pas les renommer.
- `catalog-service` → **MongoDB** base `catalog`, collection `products`, utilisateur Mongo `svc_catalog` ;
  une seule route HTTP : `POST /graphql` (plus `/health`, `/ready`, `/metrics`).
- `data/` contient du **code et de la configuration versionnés** ; seul `data/seed/` a son contenu ignoré.

### Racine
- `market.py` — **point d'entrée unique** (Windows/macOS/Linux) : `up`, `down`, `reset`, `status`, `secrets`,
  `env`, `jwt-keys`, `seed [--force]`, `psql [role]`, `mongosh`, `token [compte]`, `verify`,
  `verify-catalog`, `explain`, `backup`, `restore-test`, `purge-logs`, `tools`, `minio`, `kafka`, `events`,
  `outbox-demo`, `lake-run`, `catalog`, `time-travel`, `stream-stock [--rejeu]`,
  `stream-orders [--rejeu]`, `stream-clics [--rejeu]`, `live [--etat | --arret | --coupure]`, `clics`, `fraude`, `trafic [--rythme S --duree 3m]`, `demo [--reparer | --repetition]`, `rbac-demo`,
  `observability [--alerte | --traces]`, `e2e`, `ui`, `circuit`, `bulkhead`, `debit`, `charge [--utilisateurs N --duree 60s]`, `test-integration [service…]`.
  Toute nouvelle opération courante doit y être ajoutée (et dans le `Makefile` et le README).
- `docker-compose.yml` — **tous** les conteneurs du projet (chaque nouvelle brique s'y ajoute). Ports liés à
  `127.0.0.1`, secrets via `${VAR:?}`, healthchecks + `depends_on: condition: service_healthy`.
- `.env.example` — **généré** par `python market.py env` : mêmes variables que `.env`, **sans valeurs**,
  versionné. Ne pas le remplir à la main.
- `Makefile` — raccourcis macOS/Linux qui appellent `market.py`.
- `README.md` — porte d'entrée pour jury et équipe ; tenir à jour la section « Où en est le projet ».
- `.gitignore` (secrets, `.env`, backups, `data/seed/`) ; `.gitattributes` (LF pour les scripts exécutés dans
  les conteneurs).

### `secrets/`
`SECRETS.example.md` (modèle versionné, valeurs `__GENERATE__`) ; `SECRETS.md` (vrais secrets, **jamais
commité, ne jamais l'afficher ni le recopier**). Format : tableaux markdown `| VARIABLE | valeur | usage |`.
Reste la **source unique** (consigne de l'équipe) : `SECRETS.md` → `.env` → `.env.example`.

### `contracts/` — contract-first
- `openapi/` — un fichier par API REST versionnée (`orders.v1.yaml`, `stock.v1.yaml`, `payment.v1.yaml`,
  `auth.v1.yaml`, `dashboard.v1.yaml` ✅), avec `securitySchemes` (JWT). Source de Swagger.
- `graphql/` — `catalog.graphql` (types, queries, mutations, erreurs d'autorisation).
- `events/` ✅ — JSON Schema de chaque message : `envelope.json` (enveloppe commune : `event_id` pour la déduplication, `occurred_at` = heure métier, `aggregate_id` = clé de partition) + `order_created`, `order_paid`, `order_cancelled`, `payment_refused`, `stock_changed` (publiés), `click` (publié par le BFF de la boutique et par `data/streaming/event-producer/`). Validés par les tests unitaires d'`orders-service` et de `stock-service` en CI.
**Toujours écrire/mettre à jour le contrat AVANT le code**, et le code doit s'y conformer.

### `services/` — les microservices (volet 3)
Un dossier = un conteneur = ses propres données ; un service n'accède jamais à la base d'un autre.
- `orders-service/` — REST `/v1/orders` ; **orchestrateur de la saga** (prix au Catalogue → réservation au Stock →
  paiement → compensation si refus) ; timeout, retry, circuit breaker ; idempotence (`Idempotency-Key`) ;
  **relais de l'outbox vers Kafka** (`orders.outbox` écrite dans la transaction, puis publiée toutes les secondes ; `FOR UPDATE SKIP LOCKED`, livraison « au moins une fois », déduplication sur `event_id`). PostgreSQL `orders`, rôle `svc_orders`.
- `stock-service/` — REST `/v1/inventory`, `/v1/warehouses` ; réserve/rend du stock de façon idempotente ;
  verrou optimiste (`version`) ; **relais de l'outbox vers Kafka** (`inventory.outbox` écrite dans la
  transaction du mouvement, puis `stock_changed` publié sur `market.stock.events`, clé = `warehouse_id`).
  PostgreSQL **`inventory`**, rôle `svc_inventory`.
- `payment-service/` — REST `/v1/payments` ; refus > 200 € avec raison ; idempotence. PostgreSQL
  **`payments`**, rôle `svc_payments`.
- `catalog-service/` — **GraphQL** (Apollo Server sur Fastify) : CRUD produits, contrôle du rôle **par
  requête/mutation** via `@requireRoles`, recherche plein texte. `createProduct` est **idempotente**
  (clé `requestId`) et se fait en deux temps : produit écrit en `creation.pending` donc **invisible**,
  puis ligne de stock demandée au Stock (`POST /v1/inventory`, jeton technique) et produit publié. Un
  rejeu avec la même clé reprend la saga ou renvoie le produit ; seul un refus **définitif** du Stock
  (entrepôt inconnu) supprime le produit en attente. La suppression définitive est refusée par le Stock
  si le produit a un historique (on archive).
  MongoDB `catalog.products` + `catalog.counters` ; PostgreSQL **uniquement** pour `ops.app_logs`
  (rôle `svc_catalog`).
- `auth-service/` — **émet les JWT** RS256 (15 min) à partir du schéma `auth` (bcrypt, verrouillage de
  compte), publie la JWKS, répond au ForwardAuth de la gateway (`/v1/auth/verify`), délivre les jetons
  techniques (`client_credentials`) **+** API d'administration `POST /v1/admin/users`,
  `POST /v1/admin/roles` réservée au rôle `admin`. PostgreSQL `auth`, rôle `svc_auth`.

Structure interne **obligatoire et identique** pour chaque microservice (Node.js 22 + TypeScript +
Fastify) : chaque couche ne connaît que la suivante — `controllers` → `services` → `repositories`.
Aucun paquet partagé entre services : chacun est autonome, la duplication est assumée (volet 3).
```
<service>/
├── Dockerfile, package.json, package-lock.json, tsconfig.json, vitest.config.ts
├── src/
│   ├── index.ts        démarrage / arrêt propre (SIGTERM)
│   ├── app.ts          assemblage Fastify : contrat, validation, RBAC, /metrics, /docs
│   ├── controllers/    HTTP uniquement (lire la requête, choisir le code de retour) — zéro métier
│   ├── resolvers/      résolveurs GraphQL (vide dans les services REST)
│   ├── dto/            formes échangées avec le client (ce que décrit le contrat)
│   ├── services/       règles métier : saga, refus > 200 €, verrouillage de compte…
│   ├── clients/        appels HTTP aux autres services + timeout, retry, circuit breaker, bulkhead
│   ├── repositories/   SQL vers SA base uniquement (aucun ORM)
│   ├── entities/       formes des lignes en base (snake_case, telles que PostgreSQL les renvoie)
│   ├── security/       vérification du JWT, `requireRole()` alimenté par `x-required-roles`
│   ├── config/         env validé, pool PostgreSQL, logs, métriques, traces, chargement du contrat
│   └── exceptions/     erreurs typées + traduction en `application/problem+json` (RFC 9457)
└── test/   unit/ (règles pures) · integration/ (app.inject() sur une COPIE jetable de la base,
            `market_test`, créée par `python market.py test-integration` — jamais la base de démo)
```

### `data/` — données, temps réel, Lakehouse (volets 1, 2, 4)
- `postgres/` ✅ — `init/` (exécuté au 1er démarrage du volume, ordre numérique : rôles, extensions, schémas,
  droits, partitions), `sql/explain_demo.sql`, `scripts/` (backup, restore_test), `tests/verify.sql`
  (**28 invariants**, exécuté dans une transaction annulée) et `tests/order_rollback.sql` (atomicité
  d'une commande : l'en-tête et la première ligne disparaissent avec la transaction). Les deux sont
  lancés par `python market.py verify`.
- `mongodb/` ✅ — `init/` (collections `products` et `counters`, validation JSON Schema stricte, index texte
  nom/marque/description + catégorie, **unique partiel sur `creation.requestId`** pour l'idempotence,
  compteur `product_id`, utilisateur `svc_catalog`), `scripts/import_catalog.js` (chargement idempotent de
  `data/seed/catalog_products.json` puis recalage du compteur, appelé par `python market.py seed`),
  `tests/verify_catalog.js` (**12 invariants**, `python market.py verify-catalog`),
  `scripts/restore_test.sh` (sauvegarde, restauration dans une base temporaire puis comparaison des
  documents, des index et des options — lancé avec celui de PostgreSQL par
  `python market.py restore-test`).
- `kafka/` ✅ — mode KRaft, topics **déclarés** dans `topics.conf` (`market.orders.events` clé `order_id`, `market.stock.events` clé `warehouse_id`, `market.shop.clicks` clé `session_id`) et créés par `init.sh` (conteneur `kafka-init`, idempotent). Création automatique de topics désactivée. Journal sur volume. Schémas des messages : `contracts/events/`.
- `spark/` — config du cluster local, connecteurs Delta et Kafka.
- `rabbitmq/` *(bonus **non réalisé** : dossier vide, rien dans `docker-compose.yml`)* — files de tâches avec retry et dead-letter (Kafka = événements rejouables ; RabbitMQ = travail à faire une fois).
- `minio/` — buckets raw/staging/curated/consumption + politiques.
- `streaming/event-producer/` ✅ — simulateur de **trafic de boutique** (Python + `confluent-kafka`) :
  des parcours complets de visiteurs sur `market.shop.clicks`, débit et nombre de sessions réglables,
  graine fixe `42`. Il **annonce** le nombre de paniers abandonnés qu'il vient de créer, en appliquant
  lui-même la règle de fermeture de Spark : le job doit retrouver ce chiffre. Une commande :
  `python market.py clics [--sessions N] [--debit N]`. Il ne publie **que** des clics — de faux
  `order_created` feraient échouer le rapprochement avec PostgreSQL (ADR-013).
- `streaming/spark-jobs/` ✅ — Spark Structured Streaming. **Flux des commandes fait** :
  `orders_kafka_to_raw.py` (Kafka `market.orders.events` → `raw/order-events/`, 4 types d'événements,
  doublons conservés) puis `orders_stream_overview.py` (**watermark 10 min sur `occurred_at`**, dédup
  `event_id`, registre `staging/orders-live/` en **insertion seule**, relevé horaire **recalculé** dans
  `consumption/overview/orders-hourly/` + `orders-hourly.json`, puis **rapproché de PostgreSQL par
  JDBC heure par heure** — un écart sur une heure révolue arrête le job) — une commande :
  `python market.py stream-orders`, ADR-013. **Flux logistique fait** :
  `stock_kafka_to_raw.py` (Kafka `market.stock.events` → `raw/stock-events/`, doublons conservés) puis
  `stock_stream_current.py` (**watermark 10 min sur `occurred_at`**, **dédup `event_id`**, MERGE
  idempotent dans `staging/stock-live/`, publication de `consumption/inventory-current/`) — une commande :
  `python market.py stream-stock`, ADR-012. Le flux **complète** la photo batch `curated/postgres/stock/`,
  il ne la remplace pas. Les **alertes** (`OUT_OF_STOCK`, `NEAR_STOCKOUT`,
  `WAREHOUSE_SATURATED`) sont calculées par le même job et publiées dans
  `consumption/overview/stock-alerts.json`, servies par `GET /v1/dashboard/alerts`.
  **Flux de la boutique fait** : `clicks_kafka_to_raw.py` (Kafka `market.shop.clicks` →
  `raw/click-events/`) puis `shop_stream_usecases.py` — **fenêtre de session de 20 min** +
  watermark `occurred_at`, registre `staging/shop-sessions/` (MERGE sur `session_id`), relevé
  **recalculé** dans `consumption/overview/shop-activity.json` : **panier abandonné** (session avec
  panier et sans passage en caisse) et **pic de fraude** (fenêtre glissante de 15 min, ≥ 3 refus de
  paiement pour un même client, joints à `order_created` pour retrouver le client). Une commande :
  `python market.py stream-clics`, ADR-014. Le **suivi du flux** (messages publiés, ingérés, doublons,
  retard, débit sur la dernière minute, messages hors contrat) est publié par les **trois** jobs
  d'ingestion dans `consumption/overview/stream-health/<flux>.json` et servi par
  `GET /v1/dashboard/stream`.
  **En continu** : trois conteneurs `stream-orders`, `stream-stock`, `stream-clics` (profil `live`,
  démarrés par `up`, superviseur `live.py`) ; les commandes `stream-*` les mettent en pause.
  Arrêt brutal et reprise au checkpoint : `python market.py live --coupure`.
  **Chiffres du jour en temps réel** (ADR-016) : `orders_stream_overview.py` lit aussi `order_paid`,
  publie `consumption/overview/orders-daily-live.json` (socle batch `gross-sales-lines` ∪ flux,
  dédoublonnés sur `order_id`, rapprochés de PostgreSQL jour par jour) ; `GET /v1/dashboard/summary`
  préfère ce relevé et `stock-alerts.json`, retombe sur `summary.json` (batch), et dit d'où vient
  chaque bloc (`sources`). Les onglets relisent leurs relevés toutes les 15 s.
- `lakehouse/` ✅ — documentation du lac (les jobs, eux, vivent dans `batch/spark/` et
  `streaming/spark-jobs/`). `lakehouse/quality/` — rapport de qualité et de validation.
  `lakehouse/catalog/` — `datasets.json`, la **partie écrite à la main** du catalogue
  (description, source, responsable) ; la fraîcheur est mesurée par `data_catalog.py` et publiée
  dans `consumption/catalog/data-catalog.json`. Règles de passage entre zones : ADR-004.
- `batch/spark/` — jobs **PySpark** du batch Lakehouse ([ADR-010](docs/adr/ADR-010-pyspark-pour-le-batch.md)) :
  export PostgreSQL → `raw`, passages `staging`/`curated`, ventes brutes rapprochées avec la base,
  `overview_summary.py` qui publie le relevé servi par `dashboard-api`,
  `sales_history.py` (historique des ventes des 30 derniers jours, servi par `GET /v1/dashboard/sales-history`),
  `data_catalog.py` (catalogue de données : fraîcheur **mesurée** sur les tables, et alerte si une
  table Delta publiée n'est pas déclarée dans `data/lakehouse/catalog/datasets.json`),
  `time_travel_demo.py` (preuve du time-travel), purge des logs
  (`SELECT * FROM ops.purge_logs(n)`) et création des partitions (`orders.ensure_monthly_partitions`,
  `ops.ensure_log_partitions`). Rôle `svc_batch`, secrets lus dans `.env`. Enchaînés par
  `python market.py lake-run`. Chaque job doit être **rejouable sans doublon** (aucun `JobRepository`
  ne le garantit à notre place).
- `batch/spring-batch/` — **vide**, avec un README qui renvoie à `batch/spark/` (ADR-010).
- `dashboard-api/` ✅ — **BFF** de l'écran (Python FastAPI) : sert les agrégats publiés par Spark dans la zone
  `consumption` (`GET /v1/dashboard/summary` — chiffres du jour —, `GET /v1/dashboard/overview/orders`,
  `GET /v1/dashboard/logistics`, `GET /v1/dashboard/alerts`) et **contrôle le rôle côté
  serveur** d'après `contracts/openapi/dashboard.v1.yaml`. Derrière le ForwardAuth de la gateway (401) ; il
  **revérifie** la signature RS256 via la JWKS et rend le **403** lui-même. Rôle PostgreSQL `svc_dashboard`,
  qui n'a QUE l'INSERT dans `ops.app_logs` (traçabilité des refus) : ses chiffres viennent du Lakehouse, pas
  de SQL. `GET /v1/dashboard/logistics` est alimenté par le flux de stock (ADR-012) : `warehouseId` est
  l'**entier** de `GET /v1/warehouses`, avec `code`, `alertThresholdPct` et `lastEventAt`.
  `GET /v1/dashboard/alerts` sert les alertes calculées par le même flux (rupture, rupture proche,
  entrepôt saturé) — maille **produit, tous entrepôts confondus**, à ne pas confondre avec
  `GET /v1/inventory/low-stock` qui répond par ligne de stock.
  `GET /v1/dashboard/shop-activity` sert les deux cas d'usage de la boutique (panier abandonné, pic
  de fraude) et l'entonnoir de conversion ; `GET /v1/dashboard/stream` sert le **suivi des trois
  flux** Kafka (ADR-014). `GET /v1/dashboard/sales-history` sert l'**historique des 30 derniers
  jours** (CA par jour, évolution vs les 30 jours précédents, top 10 produits, entrepôts, canaux),
  publié par le batch `sales_history.py` depuis les agrégats de ventes déjà rapprochés.
  `GET /v1/dashboard/services` et `GET /v1/dashboard/services/timeseries` (onglet Observabilité,
  **admin seul**) sont les **seules** routes qui ne lisent pas le Lakehouse : la santé d'un service
  est une mesure de l'instant, lue dans **Prometheus** (`up`, débit, part de 5xx, p95 ; courbes
  `query_range` par service, réponses de Traefik par famille, bulkhead, circuits). Grafana n'est
  **pas** intégré en iframe (le front n'appelle que la gateway) : un lien l'ouvre.
  `GET /v1/dashboard/lakehouse` (onglet Logistique) montre le catalogue de données et l'historique
  Delta lu dans les `_delta_log/` ; `GET /v1/dashboard/order-journey?orderRef=` (onglet Commandes,
  clic sur une référence) suit une commande dans `raw/order-events` et les registres du flux, avec
  sa trace Tempo.
  Les onze routes de données sont servies et affichées dans les onglets du front (rafraîchis toutes les 15 s).
  L'onglet Logistique **écrit** aussi dans le stock (`PUT /v1/inventory/{id}` avec `If-Match`, par le
  BFF `app/api/dashboard/stock/`) : `admin` et `logistics` réussissent, `analyst` reçoit le 403 du Stock.
- `generator/` ✅ — conteneur one-shot `seeder` (Python, `market_seed/`). Graine fixe `SEED_RANDOM_SEED=42` →
  données identiques partout. Remplit PostgreSQL (120 000 commandes / 180 jours, 20 000 clients, 6 entrepôts,
  paiements, réservations, mouvements, 7 utilisateurs bcrypt, logs) et écrit `data/seed/catalog_products.json`
  (300 produits) pour MongoDB. `catalog.py` est la **source unique des `product_id`** (entiers positifs : `1`, `2`, …). Ne recharge
  pas une base déjà remplie sans `--force`. Distinct de `streaming/event-producer/` (activité **en direct**).
- `seed/` — fichier généré partagé entre les bases (**contenu ignoré par Git**).
- `pgadmin/` — outil d'inspection PostgreSQL, à la demande (`python market.py tools`), hors `up`.

### `gateway/` ✅ — Traefik
**Seule entrée** de la plateforme : ni le site e-commerce ni le dashboard n'appellent un service
directement. `traefik.yml` (statique) + `dynamic/market.yml` (routeurs et middlewares, rechargés à
chaud), **en fichiers versionnés, pas en labels Docker**. Port `8080` ; tableau de bord sur `8090`.
- **401 ici** : middleware `auth-forward` (ForwardAuth) → `GET /v1/auth/verify` d'`auth-service`.
- **403 dans chaque service** (contrat), et chaque service **revérifie** le jeton (`JWKS_URL`) : il ne
  fait pas confiance aux en-têtes `X-Auth-*` de Traefik.
- `rate-limit` 50 req/s, **`rate-limit-login` 10/min** sur `/v1/auth/login`.
- `/graphql` est routé **sans** ForwardAuth : droits par champ côté catalogue, dont un champ public.
- `/api/v1/dashboard/...` est **protégé** (ForwardAuth), le préfixe `/api` retiré par `strip-api`. Les
  anciennes pages de transition (`/overview.html`, `/logistics.html`) ont été **supprimées** : leur
  contenu est devenu les onglets de `ui/shop/`, et le front appelle ces routes depuis son BFF.
- Ni `/metrics`, ni `/docs`, ni `/health` ne sont routés ; `/v1/auth/verify` non exposé.

### `observability/` — volet 3
- `prometheus/` ✅ — `prometheus.yml` (11 cibles : 5 services Node, le BFF Python, la gateway,
  lui-même, l'exportateur Kafka, le collecteur OTel et ses métriques tirées des traces) et
  `rules/market.yml` (10 règles : service injoignable, erreurs 5xx, p95, circuit ouvert, outbox en
  retard, échec de publication Kafka, consommateur Kafka en retard, partition sans chef, **relevé de
  flux périmé**, **relevé batch périmé** — ces deux dernières s'appuient sur la jauge
  `market_releve_age_seconds` publiée par le BFF : un job de flux arrêté ne provoque aucune erreur
  HTTP, l'API continue de servir le dernier relevé publié).
  Cibles = noms de conteneurs, jamais de port publié.
- `grafana/` ✅ — trois sources de données (Prometheus, **Tempo**, PostgreSQL `ops` en
  `grafana_reader`) et **3 tableaux de bord provisionnés** (`market-services` — dont circuits, refus du bulkhead et `429`
  de la gateway —, `market-temps-reel`, `market-traces-flux`), `allowUiUpdates: false`. Identifiants `GRAFANA_ADMIN_*` dans `SECRETS.md`.
  Preuve : `python market.py observability [--alerte | --traces]`.
- `otel-collector/` ✅ — **point d'entrée unique des traces** : les six services et la gateway
  parlent OTLP/HTTP (`:4318`), le collecteur range dans Tempo et publie des métriques tirées des
  traces (`spanmetrics`, `:8889`). Aucun service ne connaît Tempo.
- `tempo/` ✅ — stockage des traces, 48 h, **aucun port publié** : on les lit dans Grafana (Explore).
  Un `kafka-exporter` complète la mesure du flux (débit par topic, retard des consommateurs) ;
  les jobs Spark n'y figurent pas, leurs offsets vivant dans leur checkpoint (ADR-012).

### UN SEUL front (décidé — [ADR-011](docs/adr/ADR-011-front-unique-boutique-et-dashboard.md))

Le sujet décrit deux interfaces ; **le projet n'en livre qu'une** : le **site e-commerce** de
`ui/shop/` ([ADR-009](docs/adr/ADR-009-site-ecommerce-nextjs.md)), qui ouvre le **dashboard** quand le
rôle connecté y a droit. Une connexion, un design system, un conteneur, et le RBAC se démontre par
l'usage normal de l'application. **`ui/dashboard/` ne sera pas créé.**

Les onglets ne sont pas déduits par l'interface : `GET /v1/me` renvoie
`allowedTabs`, calculé par `auth-service` d'après la matrice RBAC. Le tableau
ci-dessous décrit donc ce que le **serveur** répond, et les tests de bout en
bout le figent (`ci/tests/e2e/test_auth.py`).

| Qui est connecté | Ce qu'il voit |
|---|---|
| personne (visiteur) | vitrine du catalogue, fiche produit, panier, passage de commande, suivi |
| `admin` | la vitrine **+ les 5 onglets** |
| `catalog_manager` | vitrine + Vue d'ensemble + Catalogue (CRUD) |
| `analyst` | vitrine + Vue d'ensemble + Commandes + Logistique + Catalogue **en lecture** |
| `logistics` | vitrine + Vue d'ensemble + Commandes + Logistique + Catalogue **en lecture** |

`analyst` et `logistics` voient l'onglet Catalogue parce que la matrice GraphQL
leur accorde `product`, `products`, `searchProducts` et `categories` : leur
cacher l'onglet n'enlèverait aucun droit, et les priverait d'une lecture qu'ils
ont. L'écriture (`createProduct`, `updateProduct`, `archiveProduct`) leur est
refusée par `@requireRoles`, **dans le service** : le formulaire reste visible
et le refus affiché est le 403 du catalogue, pas un écran grisé par l'interface.

Règles non négociables :

- **Le front n'appelle que la gateway**, et seulement depuis son BFF (routes `/api/*` côté serveur).
  Aucun appel direct à un service, aucun appel service depuis le navigateur.
- **Visiteur anonyme** : le BFF appelle la gateway avec le compte technique `svc-shop`
  (`service_account`). Il n'existe **aucun rôle « client »** dans le projet.
- **Utilisateur connecté** : jeton obtenu par `POST /v1/auth/login` via la gateway, posé dans un
  cookie **`httpOnly` + `SameSite=Lax`** — jamais `localStorage`, jamais dans le code de la page.
  Les appels partent alors avec **son** jeton, pas avec le compte technique.
- **Masquer un onglet n'est jamais le contrôle** : le contrôle est le **403** rendu par le service
  appelé. Une URL d'onglet ouverte en direct par un rôle insuffisant doit renvoyer 403.

### `ui/` — le front unique
`ui/shop/` ✅ — **Next.js 16 + TypeScript, MUI + Emotion, Jest + RTL**. C'est un **BFF** : le navigateur
appelle `src/app/api/`, et SEUL le serveur Next appelle la gateway. Un dossier par composant avec
`.tsx`, `.styles.ts`, `.types.ts` et `.test.tsx` ; les appels sont enfermés dans `src/hooks/`, les
composants d'affichage restent de l'UI pure ; design system maison dans `src/design-system/`, l'appli
n'importe jamais MUI directement. Voir [ADR-009](docs/adr/ADR-009-site-ecommerce-nextjs.md).

Contient **la vitrine publique, l'espace `/compte` et les 5 onglets selon le rôle**, version
**améliorée** de la maquette. Les produits n'ont aucune photo : chaque sous-catégorie a son
**dessin au trait** écrit dans `src/utils/productGlyph.ts` (22 dessins, un test échoue si une
sous-catégorie du catalogue n'en a pas), posé sur le dégradé de `design-system/ProductVisual/`.
L'espace `/compte` montre le profil (`GET /v1/me`), les rôles, les onglets ouverts et **les
commandes du compte** : la liste vient de `GET /v1/orders?customerEmail=...`, filtrée **par le
serveur** sur le courriel de la session (ADR-015), et la commande en cours affiche son
**avancement en cinq étapes** (`src/utils/orderStatus.ts`, `features/commande/OrderTimeline/`).
Panier en `localStorage` ne portant que `productId`/`quantity` : **aucun prix n'est envoyé au
serveur**, et **aucune identité** non plus — `POST /api/orders` exige une session (401 sinon) et lit
le courriel de l'acheteur dans le cookie `httpOnly` (ADR-015). Il revalide les contraintes du contrat
puis appelle `POST /v1/orders` avec un **`Idempotency-Key` créé une seule fois par passage en
caisse**. Parcourir le catalogue et remplir un panier restent publics ; seul le passage en caisse
demande un compte. Les
références des commandes passées sont gardées dans un cookie `httpOnly` `market_commandes` et
`GET /api/orders/{ref}` rend **403** pour une référence absente : sans cela, le compte technique
`svc-shop` laisserait énumérer les commandes des autres.
Sera renommé **`ui/market/`** — le dossier ne contient plus seulement la boutique.

Les pages de transition `ui/overview.html` et `ui/logistics.html` (et le conteneur `logistics-ui` qui
les servait) ont été **supprimées** : leur contenu est devenu les onglets Vue d'ensemble et Logistique.

### `ci/` — intégration continue
`setup.sh` (secrets éphémères + `.env`), `build.sh` (compose validé, volume neuf, données), `test.sh`
(`verify` + `explain` + `restore-test`), `e2e.sh` (démarre la plateforme entière, attend qu'elle réponde,
joue la suite de bout en bout), `teardown.sh` (nettoyage).
`tests/e2e/` ✅ — **158 tests** contre la plateforme réellement démarrée, par ses **deux seules portes**
(gateway et boutique) : `test_auth.py` (connexion, contenu du JWT, 401), `test_rbac.py` (401/403
opération par opération et rôle par rôle, **lus dans les contrats** — aucune liste recopiée),
`test_boutique.py` (catalogue → panier → commande idempotente → suivi), `test_saga.py` (> 200 € refusé,
**stock rendu**, rejeu sans double réservation), `test_dashboard.py` (cookie `httpOnly`, onglets servis
par `allowedTabs`, URL d'onglet forcée → 403 sur les données). Une commande : `python market.py e2e`
-> `docs/evidence/e2e.txt`. `tests/ui/` ✅ — **parcours visuels** dans un vrai Chrome (Playwright, `python market.py ui`) :
vitrine, fiche, panier puis les 5 onglets pour chacun des 4 rôles ; échoue sur une erreur de
console ou une requête en échec, exige un **HTTP 403** sur chaque onglet interdit, et écrit une
capture pleine page de chaque écran dans `ci/tests/ui/captures/` (ignoré par Git). Les mots de
passe viennent de `.env`, jamais du code. `tests/load/` ✅ — `locustfile.py` : pic d'activité **par la
gateway** avec de vrais jetons (catalogue, stock, commandes, chiffres du jour, vraies commandes) ;
p50/p95/p99, débit, échecs (`429` comptés à part) — `python market.py charge` → `docs/evidence/load_test.txt`.
Le circuit breaker se montre **ouvert puis refermé** par `python market.py circuit` (paiement arrêté) →
`docs/evidence/circuit_breaker.txt`. Le dépôt est hébergé sur **GitLab** : **`.gitlab-ci.yml` doit rester à la racine** (GitLab ne lit
que ce chemin) et ne contient que l'enchaînement de ces scripts — plus les réglages Docker-in-Docker dont le
runner a besoin.

### `docs/`
- `adr/` ✅ — fiches de décision (`ADR-NNN-titre.md`, modèle dans `adr/README.md`, tenir l'index à jour).
- `data-model/` ✅ — schémas de données (Mermaid) et dictionnaire.
- `architecture/` — schémas d'architecture (dossier technique, slides).
- `dossier-technique/` — document de 15-25 pages.
- `soutenance/` — plan, scénario de démo minute par minute, questions probables du jury.
- `evidence/` ✅ — preuves générées (EXPLAIN, tests, restauration) : plan B si une démo live échoue.

### Autres
- `backups/` — sauvegardes PostgreSQL (ignorées par Git).

---

## 6. État d'avancement

| Étape | Contenu | Volet | État |
|---|---|---|---|
| 1 | PostgreSQL : 5 schémas, rôles, contraintes, index, partitions, données, backup/restore, logs+purge, CI | 1 | ✅ |
| 2 | MongoDB catalogue (même `product_id`), index texte, CRUD, ADR-003 | 1 | ✅ |
| 3 | Microservices (`orders`/`stock`/`payment`/`catalog`) + contrats `contracts/`, saga, résilience | 3 | ✅ 5 services dans `docker-compose`, saga jouée de bout en bout via la gateway ; résilience **démontrée** : circuit ouvert puis refermé (`circuit`), bulkhead (`bulkhead`), limitation de débit 429 (`debit`), charge p95/p99 (`charge`) ; tests d'intégration sur une copie jetable (`test-integration`) |
| 4 | `auth-service` (JWT RS256 + API admin) et `gateway/` (Traefik), RBAC 401/403 | 3 | ✅ 401 à la gateway (ForwardAuth), 403 dans chaque service ; sans Keycloak (ADR-005) |
| 5 | Kafka + Spark Streaming, alertes, exactly-once, checkpoint | 4 | ✅ Relais de l'outbox des commandes **et du stock** (ADR-006) ; **trois flux** : logistique (ADR-012), commandes rapprochées de PostgreSQL (ADR-013), boutique (ADR-014) ; **quatre cas d'usage** (rupture proche, entrepôt saturé, panier abandonné, pic de fraude) ; watermark + état + checkpoint + déduplication `event_id` ; **suivi du flux** (messages/s, retard, erreurs) publié par les trois jobs d'ingestion |
| 6 | MinIO + Delta, 4 zones, **batch PySpark** (ADR-010), qualité, catalogue, time-travel | 2 | ✅ Règles de passage contrôlées par les jobs (ADR-004), quarantaine **bloquante**, courriel pseudonymisé dès `staging`, catalogue **généré** (`market.py catalog`), time-travel **démontré** sur `curated/postgres/stock/` (`market.py time-travel`) |
| 7 | Prometheus, Grafana, OpenTelemetry, alertes | 3 | ✅ 11 cibles, 10 règles, alerte déclenchée en direct ; **traces OpenTelemetry** gateway → services → Tempo, métriques tirées des traces, suivi du flux Kafka (ADR-007) |
| 8 | `ui/shop/` : **front unique** — boutique + dashboard 5 onglets selon le rôle (ADR-009, ADR-011) | tous | ✅ boutique (catalogue illustré, panier, commande idempotente, suivi) **+ connexion (cookie `httpOnly`) + espace `/compte` + les 5 onglets selon `allowedTabs`** + historique des ventes, ajustement du stock, courbes Prometheus ; 254 tests Jest |
| 8b | Tests de bout en bout (`ci/tests/e2e/`, `python market.py e2e`) | transverse | ✅ 158 tests : parcours boutique, saga avec compensation, 401/403 d'après les contrats, onglets par rôle |
| 9 | Dossier technique + soutenance | — | ⏳ |

---

## 7. Ce qui existe déjà dans PostgreSQL (à réutiliser, ne pas recréer)

Base `market`, fuseau `Europe/Paris`, extensions `pgcrypto`, `citext`, `pg_stat_statements`.

| Schéma | Tables / objets clés |
|---|---|
| `orders` | `customers` ; `orders` (partitionnée par mois, PK `(order_id, created_at)`, `order_ref` généré `ORD-00010001`, enum `order_status`) ; `order_items` (co-partitionnée, `product_name_snapshot`, `warehouse_id`) ; `status_transitions` + trigger de machine à états ; `order_status_history` ; `idempotency_keys` ; `outbox` (colonne `seq` = ordre de publication, index partiel sur les non publiés) ; vue `v_recent_orders` ; fonction `ensure_monthly_partitions()` |
| `inventory` | `warehouses` (`alert_threshold_pct`) ; `stock` (`available` généré, `CHECK reserved <= quantity`, `version`) ; `reservations` (`UNIQUE(order_id, product_id, warehouse_id)`, statuts RESERVED/RELEASED/CONSUMED, `expires_at`) ; `stock_movements` (BRIN) ; vues `v_warehouse_fill`, `v_product_availability` ; `outbox` (`seq`, index partiel sur les non publiés) |
| `payments` | `payments` (statuts PENDING/AUTHORIZED/REFUSED/REFUNDED, `idempotency_key` unique, `risk_score`, `card_last4`) |
| `auth` | `roles` (5 rôles), `users` (bcrypt imposé par CHECK, verrouillage après échecs), `user_roles`, `service_accounts`, `refresh_tokens`, vue `v_user_roles` |
| `ops` | `app_logs` (partitionnée **par jour**, `trace_id`, `status_code`…), `purge_history`, vue `v_access_denied`, fonctions `purge_logs()`, `ensure_log_partitions()` |

Rôles PostgreSQL : `svc_orders`, `svc_inventory`, `svc_payments`, `svc_auth` (DML sur leur seul schéma +
INSERT dans `ops.app_logs`), `svc_catalog` (**aucun schéma** : ses données sont dans MongoDB, il n'a que
l'INSERT dans `ops.app_logs`), `svc_dashboard` (**aucun schéma** non plus : agrégats lus dans le Lakehouse,
seul l'INSERT dans `ops.app_logs`), `svc_batch` (lecture orders/inventory/payments + purge/partitions), `grafana_reader`
(lecture `ops`), `monitoring` (`pg_monitor`). Chaque rôle a `search_path`, `statement_timeout` et `CONNECTION LIMIT`.
Variables de connexion : `POSTGRES_USER`, `POSTGRES_DB`, `PG_SVC_<SERVICE>_PASSWORD` (voir `SECRETS.example.md`).

Toute modification de schéma : éditer le bon fichier dans `data/postgres/init/`, mettre à jour
`90_grants.sql`, `docs/data-model/postgresql.md` et `data/postgres/tests/verify.sql`, puis `python market.py reset`.

---

## 8. Conventions de travail

- **Contract-first** : contrat (`contracts/`) → code → tests. Routes versionnées `/v1/...`.
- **Sécurité** : jamais de secret en dur, jamais de log de mot de passe/jeton/email client ; ports sur `127.0.0.1` ;
  conteneurs en utilisateur non-root ; moindre privilège partout.
- **Montants en centimes** (entiers) ; dates en `TIMESTAMPTZ` / ISO 8601 avec fuseau.
- Chaque service expose `/health` et `/metrics` (Prometheus) et propage les traces OpenTelemetry.
- **Logs** structurés (JSON) ; les WARN/ERROR et refus 401/403 vont aussi dans `ops.app_logs`.
- **Chaque nouvelle brique** = service dans `docker-compose.yml` + dossier au bon endroit de l'arborescence
  imposée (`services/`, `data/`, `gateway/`, `observability/`, `ui/`) + secrets dans
  `SECRETS.example.md` + commande(s) dans `market.py` si utile + section README + ADR si c'est un choix.
- **Toujours prouver** : chaque exigence du sujet doit avoir une démonstration reproductible (commande, test ou
  fichier dans `docs/evidence/`), listée dans la section « Tests et preuves pour le jury » du README.
- Tester avant de livrer ; ne pas casser `python market.py verify` (28/28) ni la CI.
- Commits clairs en français (ex. `feat(catalog): mutation archiveProduct + contrôle de rôle`).

---

## 9. Questions ouvertes (à poser au prof — ne pas trancher seul)

1. **Les clients de la boutique ont-ils de vrais comptes ?** Aujourd'hui **non** : il n'existe aucun rôle
   « client », les 5 rôles sont internes et `POST /v1/orders` exige `admin` ou `service_account`. La
   boutique commande donc avec son compte technique `svc-shop` (ADR-009), **mais l'acheteur est la
   personne connectée** : son courriel est lu dans la session et l'API Commandes retrouve ou crée sa
   fiche dans `orders.customers` ([ADR-015](docs/adr/ADR-015-client-de-la-commande-identifie-par-la-session.md)).
   Plus aucune référence `CUS-` n'est saisie. Si le prof veut de vrais comptes clients, il reste à
   ajouter un sixième rôle `customer` — la résolution par courriel, elle, ne change pas.
2. Taille de l'équipe (répartition des volets pour la soutenance).

### Tranchées (ne plus en débattre)

- ~~Keycloak ?~~ → **non** : l'`auth-service` maison émet les JWT d'après le schéma `auth` (ADR-005).
- ~~Batch en Java Spring Batch ?~~ → **non, PySpark** (ADR-010), sans plan B Spring Batch.

- ~~Dashboard en HTML/JS ou framework ?~~ → **Next.js** (ADR-009, [ADR-011](docs/adr/ADR-011-front-unique-boutique-et-dashboard.md)).
- ~~Où vit le site e-commerce ?~~ → **dans `ui/shop/`, c'est le même front que le dashboard** (ADR-011).
  Pas de `ui/dashboard/`.
