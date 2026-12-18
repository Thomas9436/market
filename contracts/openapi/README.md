# Contrats OpenAPI (APIs REST)

Un fichier par API, en **OpenAPI 3.1**, **écrit avant le code**.

| Fichier | Service qui l'expose | Base de données | Opérations |
|---|---|---|---|
| [`orders.v1.yaml`](orders.v1.yaml) ✅ | [`services/orders-service/`](../../services/orders-service) | PostgreSQL, schéma `orders` | 5 |
| [`stock.v1.yaml`](stock.v1.yaml) ✅ | [`services/stock-service/`](../../services/stock-service) | PostgreSQL, schéma **`inventory`** | 11 |
| [`payment.v1.yaml`](payment.v1.yaml) ✅ | [`services/payment-service/`](../../services/payment-service) | PostgreSQL, schéma **`payments`** | 6 |
| [`auth.v1.yaml`](auth.v1.yaml) ✅ | [`services/auth-service/`](../../services/auth-service) | PostgreSQL, schéma `auth` | 11 |
| `dashboard.v1.yaml` ⏳ | [`data/dashboard-api/`](../../data/dashboard-api) | — (agrège les autres) | à venir (étape 8) |

## Ces fichiers ne sont pas de la documentation : ils **exécutent**

Chaque service charge son contrat au démarrage avec **`fastify-openapi-glue`** :

- un `operationId` du contrat = une fonction exportée par le `src/controllers/` du service ;
- les **entrées et les sorties** sont validées contre le contrat (une réponse non conforme est rejetée) ;
- `src/security/requireRole()` lit l'extension **`x-required-roles`** directement dans le contrat.

Conséquence : le code ne peut pas s'éloigner du contrat sans faire échouer les tests, et **un droit se
change à un seul endroit**. C'est aussi la source des pages Swagger (`GET /docs` de chaque service).

## Règles communes à tous les contrats

- `securitySchemes: bearerAuth` — JWT **RS256** émis par `auth-service`, validé via sa JWKS.
- **`x-required-roles` sur chaque opération** : rôles de `auth.roles`, ou tableau vide = route publique
  (connexion, JWKS, `/health`, `/ready`). C'est la matrice RBAC de CLAUDE.md, **non recopiée en TypeScript**.
- **401** (jeton absent, invalide ou expiré) filtré par la gateway puis revérifié ; **403** (rôle
  insuffisant) décidé par le service. Les deux sont journalisés dans `ops.app_logs`.
- **`Idempotency-Key`** (POST `/v1/orders` et `/v1/payments`), conforme à
  **draft-ietf-httpapi-idempotency-key-header** : en-tête absent → **400** ; même clé + même corps →
  **200** (réponse d'origine rejouée) ; même clé + **corps différent** → **422** ; requête de cette clé
  **encore en cours** → **409** + `Retry-After`.
- **`If-Match`** (PUT `/v1/inventory/{productId}`) : en-tête absent → **428**, version obsolète → **412**.
- Erreurs en **`application/problem+json`** (RFC 9457) : `type`, `title`, `status`, `detail`, `instance`,
  `traceId`. Jamais de trace d'exécution ni de donnée sensible.
- Montants **en centimes** (entiers), dates **ISO 8601 avec fuseau**, JSON en camelCase
  (les colonnes SQL restent en snake_case ; la conversion est dans `src/repositories/`).
- `additionalProperties: false` sur les corps de requête : un champ inconnu est refusé en 400 — c'est ce
  qui empêche un client d'envoyer un prix.

## Ce que contient chaque contrat

### `orders.v1.yaml` — Commandes (orchestrateur de la saga)

`POST /v1/orders` (**`Idempotency-Key` obligatoire**) enchaîne prix → écriture transactionnelle
(commande + lignes + outbox) → réservation du stock → paiement, avec **compensation** si le paiement est
refusé. Un refus donne un `201` avec `status: PAYMENT_FAILED` (résultat métier, pas erreur HTTP) ;
un circuit ouvert donne `503` immédiat. Plus `GET /v1/orders` (pagination, filtres) et
`GET /v1/orders/{orderRef}` avec **l'historique des statuts** (la preuve de la saga).

### `stock.v1.yaml` — Stock

`GET /v1/warehouses` (taux de remplissage ; refuse `catalog_manager` et `service_account`),
`GET /v1/inventory/{productId}`, `GET /v1/inventory/low-stock` (index partiel),
`PUT /v1/inventory/{productId}` (**verrou optimiste `If-Match` → 412**),
`POST`/`DELETE /v1/inventory` (**`admin` + `service_account` seulement** : appelé par `catalog-service`
avec son jeton technique), et les réservations de la saga :
`POST /v1/inventory/reservations` (**tout ou rien**, idempotent, `409` si stock insuffisant),
`…/{orderId}/release` (compensation) et `…/{orderId}/consume` (expédition).

### `payment.v1.yaml` — Paiement

`POST /v1/payments` (**`Idempotency-Key` obligatoire**) : au-dessus de **20 000 centimes (200 €)**,
réponse `201` avec `status: REFUSED` et `failureReason` — c'est ce refus qui déclenche la compensation.
Plus `GET /v1/payments/{id}`, `GET /v1/payments?orderId=`, `POST /v1/payments/{id}/refund` (idempotent).
Seuls les 4 derniers chiffres de carte circulent, et **les lectures sont réservées à `admin` et aux
comptes techniques** (un `analyst` ne voit aucun paiement unitaire).

### `auth.v1.yaml` — Auth

Routes **publiques** (on ne peut pas exiger un jeton pour en obtenir un) : `POST /v1/auth/login`
(bcrypt, **5 échecs → verrouillage 15 min et réponse 429 + `Retry-After`**, identique que l'email existe
ou non — aucune énumération de comptes ; le verrouillage réel est tracé dans `ops.app_logs`),
`/refresh` (rotation), `/logout`,
`POST /v1/auth/token` (jetons techniques `client_credentials` pour la saga),
`GET /.well-known/jwks.json` (clé publique lue par tous les services),
`GET /v1/auth/verify` (**ForwardAuth** de Traefik). Routes protégées : `GET /v1/me`
(rôles + onglets autorisés du dashboard) et `POST /v1/admin/users` · `POST /v1/admin/roles`
(**admin uniquement**, tracé).

## Vérification

```bash
bash ci/lint-contracts.sh              # Spectral : règles OpenAPI + conventions Market
bash ci/check-contracts-rbac.sh        # droits de chaque opération + matrice de CLAUDE.md
bash ci/check-contracts-rbac.sh --print  # régénère la matrice RBAC à coller dans CLAUDE.md
```

Premier étage du pipeline GitLab (`stage: contrats`) : un contrat invalide arrête tout avant même que la
base ne démarre. Les règles propres au projet sont dans [`../.spectral.yaml`](../.spectral.yaml).

Le second contrôle vérifie, sur les **33 opérations** : `x-required-roles` présent, rôles existants,
routes publiques en `security: []` explicite, `operationId` uniques par service, et **matrice RBAC de
CLAUDE.md identique aux contrats** — le document ne peut donc pas dériver des contrats sans faire échouer
la CI.
