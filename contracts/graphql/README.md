# Contrat GraphQL — API Catalogue

Le [schéma `catalog.graphql`](catalog.graphql) est exposé par le [service Catalogue](../../services/catalog-service/README.md). Le prix est exprimé en centimes et `Product.productId: Int!` correspond à `product_id` dans MongoDB. Le [générateur](../../data/generator) fournit les identifiants des données de démonstration partagées avec PostgreSQL.

[`catalog.graphql`](catalog.graphql) ✅ — écrit **avant** le code (schema-first) et chargé au démarrage
par le service : c'est la source unique du schéma **et des droits**.

## Ce que décrit le contrat

- Type `Product` : caractéristiques variables par catégorie (scalaire `ProductAttributes`, objet JSON
  libre), prix **en centimes** (`priceCents`), `status: active | inactive`, dates ISO 8601 (`DateTime`).
- Queries : `product` (par identifiant), **`products(ids:)`** (lecture par lot, utilisée par la saga de
  `orders-service`), `searchProducts` (plein texte + catégorie + statut, paginée), `categories`,
  `health` (publique).
- Mutations : `createProduct` (**idempotente**, avec `initialStock` : le catalogue demande la ligne
  de stock au Stock), `updateProduct`, `archiveProduct`, `deleteProduct`.
- Erreurs : code métier dans `extensions.code` (`PRODUCT_NOT_FOUND`, `PRODUCT_ALREADY_EXISTS`,
  `REQUEST_ID_REUSED`, `PRODUCT_HAS_HISTORY`, `BAD_USER_INPUT`, `UNAUTHENTICATED`, `FORBIDDEN`,
  `DEPENDENCY_UNAVAILABLE`), et un vrai code HTTP pour 401, 403 et 503.

## `createProduct` est idempotente

`CreateProductInput.requestId` est la clé d'idempotence de l'appelant, pendant GraphQL de l'en-tête
`Idempotency-Key` des contrats REST (exigence du volet 3). Elle rend la mutation rejouable :

| Rejeu avec le même `requestId` | Résultat |
|---|---|
| création déjà confirmée | le produit est renvoyé tel quel, rien n'est recréé |
| création interrompue (Stock non confirmé) | la saga **reprend** où elle s'était arrêtée |
| mêmes clés, **données différentes** | refus `REQUEST_ID_REUSED` (409) |

Ce qui la garantit : un **index unique partiel** sur `creation.requestId` (deux appels simultanés, un
seul produit) et un champ `creation.pending` qui rend le produit **invisible** tant que le Stock n'a
pas confirmé sa ligne — donc jamais de produit commandable sans stock.

## Les droits sont dans le contrat

```graphql
directive @requireRoles(roles: [Role!]!) on FIELD_DEFINITION
```

C'est l'équivalent GraphQL de `x-required-roles` des contrats OpenAPI : **chaque** champ de `Query` et
de `Mutation` doit porter la directive (tableau vide = champ public), sinon le service **refuse de
démarrer**. Le contrôle est donc fait **par requête et par mutation**, comme l'exige le sujet.

La CI (`bash ci/check-contracts-rbac.sh`) vérifie que les rôles existent, qu'aucun champ n'est oublié,
et que le tableau RBAC de [`CLAUDE.md`](../../CLAUDE.md) correspond toujours au contrat.

Les `product_id` (entiers positifs : `1`, `2`…) viennent de [`../../data/generator/`](../../data/generator) :
**source unique**, partagée avec PostgreSQL (lien logique, sans clé étrangère).
