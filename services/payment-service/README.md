# `payment-service` — API Paiement

API REST d'**autorisation, refus et remboursement**.
Données : PostgreSQL, schéma **`payments`**, rôle SQL **`svc_payments`**.

- **Contrat :** [`../../contracts/openapi/payment.v1.yaml`](../../contracts/openapi/payment.v1.yaml)
- **Technologie :** Node.js 22 + TypeScript strict + Fastify ([ADR-008](../../docs/adr/ADR-008-nodejs-services.md))

## Routes

| Route | Rôles | Comportement notable |
|---|---|---|
| `POST /v1/payments` | admin, service_account | `Idempotency-Key` **obligatoire** ; au-dessus de 20 000 centimes → `201` avec `status: REFUSED` |
| `GET /v1/payments` | admin, service_account | Filtres `orderId`, `status`, pagination |
| `GET /v1/payments/{paymentId}` | admin, service_account | Détail |
| `POST /v1/payments/{paymentId}/refund` | admin, service_account | Idempotent ; `409` si le paiement n'est pas `AUTHORIZED` |
| `GET /health` · `/ready` · `/metrics` · `/docs` | publiques | Sondes, métriques, Swagger UI |

`analyst` n'a **aucun** accès : un paiement est une donnée financière. Les rôles viennent de
`x-required-roles` dans le contrat, pas du code.

## Un refus n'est pas une erreur

Au-dessus de la limite, la réponse est **`201` avec `status: REFUSED`** et une `failureReason`.
C'est ce résultat métier qui déclenche la compensation de la saga côté Commandes. Les **5xx** sont réservés
aux vraies pannes : si le service répondait 4xx/5xx pour un refus, le service appelant ne pourrait plus
distinguer « refusé » de « injoignable », et retenterait un paiement déjà tranché.

## Idempotence (draft-ietf-httpapi-idempotency-key-header)

| Situation | Code |
|---|---|
| En-tête absent ou trop court | **400** `idempotency-key-missing` |
| Même clé, même corps, terminé | **200**, le paiement existant |
| Même clé, corps différent | **422** `idempotency-key-reuse` |
| Même clé, tentative en cours | **409** `request-in-progress` + `Retry-After` |

La garantie ne vient pas du code mais de la colonne **`UNIQUE idempotency_key`** : une ligne `PENDING` est
insérée **avant** tout appel au prestataire, donc deux requêtes simultanées ne peuvent pas débiter deux fois
(testé). Une tentative `PENDING` abandonnée (processus tué en plein paiement) libère sa clé après
`PAYMENT_PENDING_TIMEOUT_S`, sinon elle resterait bloquée indéfiniment.

## Simulation de panne

`PAYMENT_LATENCY_MS` et `PAYMENT_FAILURE_RATE` provoquent lenteur et erreurs, pour éprouver le timeout, le
retry et le circuit breaker du service Commandes. `PAYMENT_FAILURE_RATE > 0` est **refusé au démarrage**
si `NODE_ENV=production`.

Le **score de risque** est déterministe (hash de `orderId`, montant et moyen de paiement) : même commande =
même score, donc une démonstration ou un test reste reproductible.

## Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `PG_SVC_PAYMENTS_PASSWORD` | — (**obligatoire**) | Mot de passe du rôle `svc_payments` |
| `POSTGRES_HOST` / `POSTGRES_PORT` / `POSTGRES_DB` | `postgres` / `5432` / `market` | Connexion |
| `PAYMENT_MAX_AMOUNT_CENTS` | `20000` | Limite au-delà de laquelle on refuse |
| `PAYMENT_RISK_THRESHOLD` | `0.95` | Score de risque au-delà duquel on refuse |
| `PAYMENT_LATENCY_MS` / `PAYMENT_FAILURE_RATE` | `0` / `0` | Simulation de panne |
| `PAYMENT_PENDING_TIMEOUT_S` | `60` | Délai avant de libérer une tentative abandonnée |
| `JWKS_URL` ou `JWT_PUBLIC_KEY` | — | Vérification des jetons |
| `AUTH_DISABLED` | `false` | Développement seulement ; refusé en production |

## Tests

```bash
npm run test:unit          # score de risque, configuration (aucune base)
python market.py test-integration payment   # depuis la racine : copie jetable de la base (market_test)
npm test
```

Les réponses d'intégration sont validées contre le contrat. Les tests utilisent des commandes
`order_id >= 995000000` et des clés préfixées `test-payment-`, puis nettoient derrière eux.
