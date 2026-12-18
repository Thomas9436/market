# `orders-service` — API Commandes (orchestrateur de la saga)

API REST des commandes. **C'est ce service qui orchestre la saga.**
Données : PostgreSQL, schéma **`orders`**, rôle SQL **`svc_orders`**.

- **Contrat :** [`../../contracts/openapi/orders.v1.yaml`](../../contracts/openapi/orders.v1.yaml)
- **Technologie :** Node.js 22 + TypeScript strict + Fastify, `opossum` (circuit breaker), `undici`
  ([ADR-008](../../docs/adr/ADR-008-nodejs-services.md))

## Routes

| Route | Rôles | Comportement notable |
|---|---|---|
| `POST /v1/orders` | admin, service_account | `Idempotency-Key` **obligatoire** ; enchaîne la saga ; `201` même si le paiement est refusé |
| `GET /v1/orders` | admin, analyst, logistics, service_account | Vue `v_recent_orders` (nom client abrégé), filtres statut/client/dates, pagination |
| `GET /v1/orders/{orderRef}` | idem | Lignes + **historique des statuts** |
| `GET /health` · `/ready` · `/metrics` · `/docs` | publiques | `/ready` expose l'état des circuits |

## La saga, étape par étape

```
1. catalogue   prix et noms (CatalogClient)          produit inconnu/archivé -> 422
2. écriture    commande PENDING + lignes + outbox    UNE transaction
               + clé d'idempotence (102 = en cours)
3. stock       POST /v1/inventory/reservations        -> STOCK_RESERVED
                                                      stock insuffisant -> CANCELLED + 409
4. paiement    POST /v1/payments                      autorisé -> PAID
                                                      refusé   -> release du stock + PAYMENT_FAILED
```

**Un paiement refusé n'est pas une erreur** : la réponse est `201` avec `status: PAYMENT_FAILED` et la
raison. La compensation (`release`) a déjà eu lieu. Si le Paiement est **injoignable**, le stock est quand
même rendu avant de remonter le `503` — sinon il resterait bloqué 15 minutes.

## Publication des événements (relais de l'outbox)

À l'étape 2 ci-dessus, l'événement est écrit dans `orders.outbox` **dans la transaction de la
commande** : commande annulée = aucun événement, événement présent = commande enregistrée. Il n'existe
pas de « commit » commun à PostgreSQL et à Kafka, donc on ne publie jamais directement depuis la saga.

Une boucle (`src/services/outboxRelay.service.ts`) tourne toutes les secondes :

```
verrouille un lot    SELECT ... WHERE published_at IS NULL ORDER BY seq
                     FOR UPDATE SKIP LOCKED      (plusieurs conteneurs ne se marchent pas dessus)
publie              market.orders.events, clé = order_id, producteur idempotent, acks=-1
marque publié       UPDATE ... SET published_at = now()    (même transaction que le verrou)
```

Conséquences à connaître :

- **publication en échec → rien n'est marqué** : les événements repartent au tour suivant. Une panne de
  Kafka n'empêche pas de vendre, elle ne fait que retarder le dashboard.
- **livraison « au moins une fois »** : un doublon est possible si le `COMMIT` échoue après une
  publication réussie. Le consommateur déduplique sur `event_id` (présent dans l'enveloppe et dans les
  en-têtes Kafka). Voir [ADR-006](../../docs/adr/ADR-006-kafka-outbox-evenements.md).
- `occurred_at` vaut `created_at`, pas l'heure de publication : les fenêtres Spark restent justes même
  si le relais a du retard.
- métriques : `outbox_events_published_total`, `outbox_publish_errors_total`, `outbox_pending_events`,
  `outbox_relay_duration_seconds`. **`outbox_pending_events` qui monte sans redescendre est l'alerte** :
  broker injoignable ou relais arrêté.

Les quatre types publiés (`order_created`, `order_paid`, `order_cancelled`, `payment_refused`) ont leur
schéma dans [`contracts/events/`](../../contracts/events) ; un test unitaire valide ce que le relais
produit contre ces contrats, et refuse tout `insertEvent()` sans contrat.

Les transitions sont imposées par un **trigger PostgreSQL** (`orders.status_transitions`) : un message
rejoué ne peut pas faire revenir une commande en arrière, et l'historique est écrit par la base, pas par le
code.

## Idempotence

| Situation | Code |
|---|---|
| En-tête absent | **400** |
| Même clé, même corps, saga terminée | **200**, la commande d'origine |
| Même clé, **corps différent** | **422** |
| Même clé, saga **encore en cours** | **409** + `Retry-After` |

`orders.idempotency_keys` stocke un **hash stable du corps** (l'ordre des clés et des lignes n'influe pas) et
le code de réponse. `response_status = 102` marque une saga en cours ; au-delà de 2 minutes, la tentative est
considérée abandonnée et la saga **reprend là où elle s'était arrêtée** plutôt que de bloquer la clé.

## Résilience des appels sortants

Tout passe par `clients/httpClient.ts` : **timeout** (`HTTP_TIMEOUT_MS`), **retry** avec backoff
exponentiel + **jitter** (sans jitter, tous les clients réessaieraient en même temps et achèveraient le
service qui redémarre), **circuit breaker** et **bulkhead** (limite de concurrence par service appelé).

Le **retry n'est autorisé que sur des appels idempotents** : réservation (`UNIQUE` côté Stock), compensation,
et paiement (clé dérivée de la commande). Un **409 « stock insuffisant »** est déclaré comme réponse attendue :
il ne compte ni comme échec du circuit, ni comme motif de retry.

Circuit ouvert → **503 immédiat** (`dependency`, `circuitState` dans le corps), sans attendre le timeout d'un
service qu'on sait indisponible. Mesuré dans les tests : moins de 300 ms au lieu de 2 × 1,5 s.

## Catalogue : deux implémentations

`CATALOG_MODE=stub` lit `data/seed/catalog_products.json` (même source de `product_id` que PostgreSQL et
MongoDB) ; `CATALOG_MODE=graphql` interrogera `catalog-service`. La saga ne change pas : les deux
implémentent la même interface.

**Le client n'envoie jamais de prix** : `additionalProperties: false` sur le corps refuse un champ
`unitPriceCents`, et le prix retenu est celui du catalogue, figé dans la commande.

## Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `PG_SVC_ORDERS_PASSWORD` | — (**obligatoire**) | Mot de passe du rôle `svc_orders` |
| `AUTH_SERVICE_URL` / `STOCK_SERVICE_URL` / `PAYMENT_SERVICE_URL` | `http://<service>:3000` | Services appelés |
| `SVC_CLIENT_ID` / `SVC_CLIENT_SECRET` | `svc-orders` / — | Compte technique de la saga (obligatoire en production) |
| `CATALOG_MODE` / `CATALOG_SEED_FILE` | `stub` / `/app/data/seed/...` | Source des prix |
| `HTTP_TIMEOUT_MS` / `HTTP_RETRIES` / `HTTP_RETRY_BASE_MS` | `3000` / `2` / `100` | Timeout et retry |
| `BULKHEAD_MAX_CONCURRENT` | `10` | Appels simultanés par service appelé |
| `CIRCUIT_ERROR_THRESHOLD_PCT` / `CIRCUIT_RESET_TIMEOUT_MS` / `CIRCUIT_VOLUME_THRESHOLD` | `50` / `10000` / `3` | Circuit breaker |
| `KAFKA_ENABLED` | `false` | Démarre le relais de l'outbox. `true` dans `docker-compose.yml`, `false` pour les tests |
| `KAFKA_BROKERS` / `KAFKA_TOPIC_ORDERS` | `kafka:9092` / `market.orders.events` | Broker et topic de publication |
| `OUTBOX_RELAY_INTERVAL_MS` / `OUTBOX_RELAY_BATCH_SIZE` | `1000` / `100` | Fréquence et taille des lots du relais |

## Tests

```bash
npm run test:unit          # hash du corps, catalogue en mode stub, contrats d'événements
npm run test:events        # seulement les contrats d'événements (ce que lance la CI)
python market.py test-integration orders   # depuis la racine : copie jetable de la base (market_test)
```

Les tests d'intégration utilisent de **vrais appels HTTP** vers des doubles de Stock, Paiement et Auth
([`test/integration/doubles.ts`](test/integration/doubles.ts)) : c'est le seul moyen de provoquer une panne à
la demande et de vérifier l'ouverture du circuit. Le bout-en-bout avec les vrais services est dans
`ci/tests/e2e/` (étape 7).

Les commandes créées sont retrouvées par leur clé d'idempotence (`test-order-…`) et supprimées avec le rôle
admin : `svc_orders` n'a pas le droit de supprimer une commande, et c'est voulu.

## Points à connaître avant de reprendre ce code

1. **La clé de partition circule en TEXTE** (`created_at_key`), pas en `Date` : `pg` renvoie les
   `TIMESTAMPTZ` en millisecondes alors que PostgreSQL stocke des microsecondes, et la clé étrangère
   `(order_id, order_created_at)` ne correspondait plus.
2. `orders.customers` a aussi une colonne `created_at` : les colonnes sont **préfixées** dans les jointures,
   sinon PostgreSQL refuse la requête (référence ambiguë).
3. **50 articles au maximum par commande**, somme des quantités (`CHECK (item_count BETWEEN 1 AND 50)`).
   Le service refuse en `400` avec un message clair avant d'écrire.
4. L'identifiant du paiement n'est pas stocké dans `orders` : il est lu depuis l'**outbox**, parce qu'un
   service ne lit jamais la base d'un autre.
5. L'annulation et le remboursement ne sont pas implémentés (bonus prévu) ; les transitions existent déjà
   dans `orders.status_transitions` et `payment-service` a sa route `refund`.
