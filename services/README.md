# `services/` — les microservices (volet 3)

Un dossier = un microservice = un conteneur = **ses propres données**. Un service n'accède **jamais** à la
base d'un autre : les échanges passent par les API (via la gateway) ou par Kafka.

Tous sont démarrés par `python market.py up` et joignables **uniquement par la gateway**
([`../gateway/`](../gateway), port 8080) pour les interfaces ; leurs ports directs
(3001-3005, sur `127.0.0.1`) ne servent qu'au débogage et aux pages Swagger.

| Dossier | API | Données | Contrat | Rôle |
|---|---|---|---|---|
| [`orders-service/`](orders-service) | REST `/v1/orders` | PostgreSQL schéma `orders` (`svc_orders`) | `contracts/openapi/orders.v1.yaml` | Commandes + **orchestration de la saga**, idempotence (`Idempotency-Key`), outbox Kafka |
| [`stock-service/`](stock-service) | REST `/v1/inventory`, `/v1/warehouses` | PostgreSQL schéma **`inventory`** (`svc_inventory`) | `contracts/openapi/stock.v1.yaml` | Stock et entrepôts, réserve/rend de façon idempotente, verrou optimiste (`version`) |
| [`payment-service/`](payment-service) | REST `/v1/payments` | PostgreSQL schéma **`payments`** (`svc_payments`) | `contracts/openapi/payment.v1.yaml` | Encaissement, **refus au-dessus de 200 €** avec raison |
| [`catalog-service/`](catalog-service) | **GraphQL** `/graphql` | MongoDB `catalog.products` (+ `ops.app_logs`, rôle `svc_catalog`) | `contracts/graphql/catalog.graphql` | Produits (CRUD, recherche plein texte), contrôle du rôle **par requête et par mutation** (`@requireRoles`), crée la ligne de stock à la création |
| [`auth-service/`](auth-service) | REST `/v1/admin/users`, `/v1/admin/roles` | PostgreSQL schéma `auth` (`svc_auth`) | `contracts/openapi/auth.v1.yaml` | **Émet les JWT** RS256 (5 rôles, JWKS, ForwardAuth de la gateway) + administration des comptes |

> **Noms de dossiers ≠ noms de schémas SQL.** L'arborescence impose `stock-service` et `payment-service`,
> mais les schémas et rôles PostgreSQL gardent leurs noms d'origine : `inventory` / `svc_inventory` et
> `payments` / `svc_payments`. Rien n'a été renommé côté base.

## Structure interne commune

```
<service>/
├── Dockerfile, requirements.txt
├── app/
│   ├── main.py      démarrage, Swagger, /metrics Prometheus, /health
│   ├── api/         routes HTTP (fines, sans logique métier)
│   ├── domain/      règles métier (saga, statuts)
│   ├── clients/     appels aux autres services + circuit breaker / retry / timeout
│   ├── db/          accès à SA base uniquement
│   └── security/    vérification JWT, @require_role(...)
└── tests/
```

## Ce qui n'est pas ici

| Besoin | Où |
|---|---|
| Contrats d'API (écrits **avant** le code) | [`../contracts/`](../contracts) |
| API Dashboard (BFF), bases, Kafka, Spark, Lakehouse, batch | [`../data/`](../data) |
| Entrée unique et vérification du JWT (401) | [`../gateway/`](../gateway) |
| Prometheus, Grafana, OpenTelemetry | [`../observability/`](../observability) |
| Interface Market (5 onglets) | [`../ui/`](../ui) |
| Tests de bout en bout et de charge | [`../ci/tests/`](../ci/tests) |

Chaque service expose `/health` et `/metrics`, journalise en JSON, propage les traces OpenTelemetry, et
renvoie **403** si le rôle est insuffisant (le **401** est traité par la gateway). Montants **en centimes**.
