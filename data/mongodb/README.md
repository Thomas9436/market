# MongoDB — catalogue produits

Base `catalog`, collections `products` (300 produits aux caractéristiques variables selon la catégorie)
et `counters` (attribution des `product_id`)
(c'est la raison du choix de MongoDB, [ADR-003](../../docs/adr/ADR-003-mongodb-catalogue.md)).
Exposée par [`services/catalog-service/`](../../services/catalog-service) en **GraphQL**.

| Fichier | Rôle |
|---|---|
| [`init/01_catalog.js`](init/01_catalog.js) | Collections, **validation JSON Schema** (stricte), 8 index dont un **index texte** nom + marque + description et un **unique partiel** sur `creation.requestId`, et le compteur `product_id` |
| [`init/02_app_user.js`](init/02_app_user.js) | Utilisateur `svc_catalog` (`readWrite` sur `catalog` uniquement) — moindre privilège, comme les rôles PostgreSQL |
| [`scripts/import_catalog.js`](scripts/import_catalog.js) | Chargement idempotent de `data/seed/catalog_products.json` (appelé par `python market.py seed`), puis recalage du compteur `product_id` |
| [`tests/verify_catalog.js`](tests/verify_catalog.js) | **12 invariants** du catalogue (`python market.py verify-catalog`) |
| [`scripts/restore_test.sh`](scripts/restore_test.sh) | **Restauration testée** : `mongodump` du catalogue, restauration dans une base temporaire, comparaison des documents, des index et des options, puis suppression de la copie (`python market.py restore-test`) |

Les scripts de `init/` ne sont joués qu'au **premier** démarrage du volume (`docker-entrypoint-initdb.d`),
exactement comme `data/postgres/init/`. Pour les rejouer : `python market.py reset`.

## Points à connaître

- **`product_id` est partagé avec PostgreSQL** (entier positif, `INTEGER` côté SQL) : c'est un **lien
  logique**, sans clé étrangère possible entre les deux bases. La source unique est
  `data/generator/market_seed/catalog.py`.
- **Prix en centimes** (entiers), `currency: EUR` : même règle que dans PostgreSQL.
- **Les identifiants viennent du compteur `counters`** (`$inc` atomique), jamais d'un
  `max(product_id) + 1` : deux créations simultanées tireraient le même numéro. Le seed et le
  démarrage du service le recalent sur le catalogue (`$max`), parce que le seed écrit les produits
  directement en base sans passer par l'API.
- **`createProduct` est idempotente** : le sous-document `creation` (clé `requestId` + empreinte)
  rend l'appel rejouable, et `creation.pending` rend un produit **invisible** tant que le Stock n'a
  pas confirmé sa ligne. Voir [ADR-003](../../docs/adr/ADR-003-mongodb-catalogue.md).
- Un produit déjà commandé est **archivé** (`status: "inactive"`, `archived_at` daté), jamais supprimé.
- Connexion applicative : `mongodb://svc_catalog:***@mongodb:27017/catalog` (mot de passe dans `.env`).
  Inspection : `python market.py tools` → mongo-express sur http://localhost:8082.
