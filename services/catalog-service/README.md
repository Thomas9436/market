# catalog-service — API Catalogue (GraphQL)

API **GraphQL** du catalogue produits : lecture, recherche plein texte, création, modification,
archivage et suppression. Données : **MongoDB**, base `catalog`, collection `products`.

- **Technologie :** Node.js 22 + TypeScript + **Apollo Server** sur Fastify ([ADR-008](../../docs/adr/ADR-008-nodejs-services.md))
- **Base :** MongoDB 8 ([ADR-003](../../docs/adr/ADR-003-mongodb-catalogue.md)) — PostgreSQL **uniquement** pour `ops.app_logs`
- **Contrat :** [`../../contracts/graphql/catalog.graphql`](../../contracts/graphql/catalog.graphql) (schema-first, écrit avant le code)
- **Étape du projet :** 2-3 ✅

```bash
npm install
npm run dev                  # http://localhost:3000/graphql (Apollo Sandbox si EXPOSE_DOCS=true)
npm test                     # 23 tests unitaires + 36 tests d'intégration
npm run test:unit            # sans base
python market.py test-integration catalog   # depuis la racine : copie jetable de la base (market_test)
```

## Ce que le service expose

| Route | Rôle |
|---|---|
| `POST /graphql` | **toute** l'API (queries et mutations) |
| `GET /health` | sonde de vie (ne touche aucune base) |
| `GET /ready` | sonde de disponibilité : état de MongoDB, et de PostgreSQL (dégradé toléré) |
| `GET /metrics` | métriques Prometheus, dont `graphql_operation_duration_seconds` par opération |

## Droits : par requête et par mutation

Les droits ne sont **pas** écrits dans le code : ils viennent de la directive `@requireRoles` du
contrat, lue au démarrage par [`src/config/contract.ts`](src/config/contract.ts) et appliquée champ par
champ par [`src/security/requireRoles.ts`](src/security/requireRoles.ts).

- Un champ de `Query` ou `Mutation` **sans** `@requireRoles` **empêche le démarrage** : aucun champ ne
  peut rester ouvert par oubli.
- Un champ du contrat sans résolveur (ou l'inverse) empêche aussi le démarrage.
- `@requireRoles(roles: [])` = champ public, et c'est le cas **uniquement** de la sonde `health`.
- GraphQL renvoie d'habitude `200` avec un tableau `errors` : ici les refus donnent un vrai **401**
  ou **403** HTTP (la gateway et le dashboard s'appuient dessus) et sont écrits dans `ops.app_logs`.

Le tableau des droits est généré depuis le contrat et vérifié par la CI :

```bash
bash ci/check-contracts-rbac.sh           # échoue si CLAUDE.md et le contrat divergent
bash ci/check-contracts-rbac.sh --print   # régénère les tableaux
```

## Lien avec les autres services

```
orders-service ──(query products(ids))──► catalog-service ──(POST /v1/inventory)──► stock-service
    saga : prix et statut du produit            jeton technique service_account
```

- **Lecture par lot** : `products(ids: [Int!]!)` renvoie prix et statut en un appel — c'est ce
  qu'utilise la saga de `orders-service` pour valoriser une commande (son client a un mode `stub` tant
  que le catalogue n'est pas démarré, `CATALOG_MODE=graphql` pour passer sur cette API).
- **`createProduct` est idempotente** et se déroule en deux temps : le produit est écrit en
  `creation.pending` (donc **invisible en lecture** : jamais de produit commandable sans stock), puis
  le Stock crée la ligne et le produit est publié. L'appelant fournit une clé `requestId` :
  - rejeu après succès ⇒ le produit est renvoyé, rien n'est recréé ;
  - rejeu après une **panne** du Stock ⇒ la saga **reprend** à l'étape du Stock ;
  - même clé avec d'autres données ⇒ `REQUEST_ID_REUSED` (409) ;
  - refus **définitif** du Stock (entrepôt inconnu, `404` ⇒ `BAD_USER_INPUT`) ⇒ le produit en attente
    est supprimé, son identifiant et son SKU sont libérés (rejouer n'y changerait rien).
- **`deleteProduct`** (rôle `admin`) demande d'abord au Stock de supprimer les lignes de stock. Un
  `409` du Stock (mouvements ou réservations) ⇒ erreur `PRODUCT_HAS_HISTORY`, rien n'est supprimé : la
  voie normale est `archiveProduct`.
- Les appels sortants passent par [`src/clients/httpClient.ts`](src/clients/httpClient.ts) :
  **timeout, retry (appels idempotents seulement), circuit breaker et bulkhead**.

## Structure

Identique aux autres services (structure imposée par [CLAUDE.md](../../CLAUDE.md)) :
`resolvers` → `services` → `repositories`, aucune règle métier dans les résolveurs.

```
src/
├── index.ts        démarrage / arrêt propre (SIGTERM)
├── app.ts          Fastify + Apollo, sondes, /metrics
├── resolvers/      résolveurs GraphQL + scalaires DateTime et ProductAttributes
├── services/       règles métier (saga createProduct, archivage, slug unique)
├── repositories/   accès MongoDB (et ops.app_logs côté PostgreSQL)
├── clients/        appels au Stock et à auth-service (jeton technique)
├── dto/ entities/  camelCase du contrat <-> snake_case des documents
├── security/       vérification du JWT (JWKS), contrôle de rôle par champ
├── config/         env validé, contrat, MongoDB, PostgreSQL, logs, métriques, traces
└── exceptions/     erreurs typées -> extensions.code GraphQL / problem+json REST
```

## Exemples

```bash
# Prix et statut de deux produits (ce que fait la saga des commandes)
curl -s localhost:3004/graphql -H 'content-type: application/json' \
  -H "authorization: Bearer $JETON" \
  -d '{"query":"{ products(ids:[1,2]) { productId name priceCents status } }"}'

# Création d'un produit + sa ligne de stock (saga), idempotente par requestId.
# Rejouer la MÊME commande ne crée pas un second produit.
REQ="demo-$(openssl rand -hex 6)"
curl -s localhost:3004/graphql -H 'content-type: application/json' \
  -H "authorization: Bearer $JETON" \
  -d "{\"query\":\"mutation(\$i: CreateProductInput!) { createProduct(input: \$i) { productId status } }\",
       \"variables\":{\"i\":{\"requestId\":\"$REQ\",\"sku\":\"DEMO-$REQ\",\"name\":\"Produit de démo\",
       \"brand\":\"Marktest\",\"category\":\"Audio\",\"priceCents\":2599,
       \"initialStock\":{\"warehouseId\":1,\"quantity\":5}}}}"

# Recherche plein texte
curl -s localhost:3004/graphql -H 'content-type: application/json' \
  -H "authorization: Bearer $JETON" \
  -d '{"query":"{ searchProducts(text:\"casque\", status:active, limit:5) { total items { productId name priceCents } } }"}'
```

## Variables d'environnement

Toutes validées au démarrage par [`src/config/env.ts`](src/config/env.ts) (le service refuse de
démarrer si l'une manque) : `MONGO_HOST`, `MONGO_DB`, `MONGO_SVC_CATALOG_PASSWORD`, `POSTGRES_HOST`,
`PG_SVC_CATALOG_PASSWORD`, `JWKS_URL` (ou `JWT_PUBLIC_KEY`), `AUTH_SERVICE_URL`, `STOCK_SERVICE_URL`,
`SVC_CLIENT_ID`, `SVC_CLIENT_SECRET`, `GRAPHQL_SCHEMA`, `EXPOSE_DOCS`, `GRAPHQL_MAX_DEPTH`.
Valeurs : `secrets/SECRETS.md` → `.env` (`python market.py env`), jamais en dur.

`AUTH_DISABLED=true` contourne le contrôle de rôle **en local uniquement** : la combinaison avec
`NODE_ENV=production` est refusée au démarrage, comme `EXPOSE_DOCS=true` (introspection).
