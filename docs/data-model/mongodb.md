# Modèle de données MongoDB — catalogue produits

Base `catalog`, deux collections : `products` (≈ 300 documents) et `counters` (1 document, le
compteur des `product_id`).
Exposée uniquement par [`services/catalog-service/`](../../services/catalog-service) en GraphQL.
Choix et conséquences : [ADR-003](../adr/ADR-003-mongodb-catalogue.md).

```mermaid
flowchart LR
  subgraph mongo["MongoDB — base catalog"]
    P["products<br/>product_id (entier), sku, slug<br/>attributes : libre par catégorie<br/>creation : idempotence de createProduct"]
    C["counters<br/>_id: product_id, value<br/>attribution atomique des identifiants"]
    C -. "$inc à chaque création" .-> P
  end
  subgraph pg["PostgreSQL — base market"]
    OI["orders.order_items.product_id"]
    ST["inventory.stock.product_id"]
  end
  P -. "lien LOGIQUE (pas de clé étrangère possible)<br/>vérifié par les API" .-> OI
  P -. " " .-> ST
```

## Dictionnaire de la collection `products`

| Champ | Type BSON | Obligatoire | Règle |
|---|---|---|---|
| `product_id` | `int` | ✅ | **entier positif** — identifiant partagé avec PostgreSQL, **unique** |
| `sku` | `string` | ✅ | référence logistique, **unique** |
| `name` | `string` | ✅ | ≤ 120 caractères (même limite que `product_name_snapshot` côté commandes) |
| `slug` | `string` | ✅ | dérivé du nom, **unique** (URL de la fiche produit) |
| `brand` | `string` | ✅ | — |
| `category` / `subcategory` | `string` | ✅ / — | la catégorie détermine les `attributes` attendus |
| `description` | `string` | — | indexée en plein texte |
| `price_cents` | `int` | ✅ | **centimes entiers ≥ 0** : même règle que PostgreSQL, aucun flottant |
| `currency` | `string` | ✅ | `EUR` uniquement |
| `status` | `string` | ✅ | `active` \| `inactive` (archivé) |
| `attributes` | `object` | ✅ | **schéma libre** : c'est la raison du choix de MongoDB |
| `tags` | `array<string>` | — | facettes de l'onglet Catalogue |
| `rating` | `object` | — | `{ average: 0..5, count: int }` |
| `popularity` | `number` | — | poids utilisé par le générateur et le tri par défaut |
| `created_at` / `updated_at` | `date` | — | ISO 8601 à l'écriture, `date` BSON en base |
| `archived_at` | `date` \| `null` | — | daté **si et seulement si** `status = inactive` |
| `creation` | `object` | — | idempotence de `createProduct` : `{ requestId, signature, pending }`. Absent des 300 produits du seed, qui n'ont pas été créés par l'API |

### Sous-document `creation` et collection `counters`

| Champ | Type BSON | Règle |
|---|---|---|
| `creation.requestId` | `string` | clé d'idempotence de l'appelant, `^[A-Za-z0-9_-]{1,128}$`, **unique** (index partiel) |
| `creation.signature` | `string` | empreinte des données de la demande : refuse le même `requestId` avec un contenu différent |
| `creation.pending` | `bool` | `true` tant que le Stock n'a pas confirmé la ligne. Un document `pending` est **invisible en lecture** |

| Collection `counters` | Type BSON | Règle |
|---|---|---|
| `_id` | `string` | `"product_id"` |
| `value` | `int` | dernier identifiant attribué ; `$inc` **atomique** à chaque création, recalé par `$max` (jamais de recul) |

La **validation JSON Schema est stricte** (`validationLevel: strict`,
`validationAction: error`, cf. [`data/mongodb/init/01_catalog.js`](../../data/mongodb/init/01_catalog.js)) :
un document hors schéma est **refusé par le serveur**, pas seulement par le code. Schéma souple ne veut
pas dire aucune règle.

## Index

| Index | Champs | À quoi il sert |
|---|---|---|
| `uq_product_id` | `product_id` (unique) | lecture par identifiant, lien avec PostgreSQL, lecture par lot de la saga |
| `uq_sku` | `sku` (unique) | unicité logistique |
| `uq_slug` | `slug` (unique) | URL de la fiche produit |
| `txt_search` | **texte** : `name` (poids 10), `brand` (5), `description` (1) | recherche de l'onglet Catalogue, tri par pertinence |
| `idx_category_status` | `category`, `status` | filtres de l'onglet Catalogue |
| `idx_status_popularity` | `status`, `popularity ↓` | tri par défaut sans étape de tri en mémoire |

## Ce qui n'est pas dans MongoDB (et pourquoi)

- **Les quantités en stock** : elles sont dans PostgreSQL (`inventory.stock`), avec les `CHECK` qui
  rendent la survente impossible. Le catalogue demande au Stock de créer la ligne à la création d'un
  produit, il ne la gère jamais lui-même.
- **Les commandes** : PostgreSQL (`orders`), transactions obligatoires.
- **Aucune jointure entre les deux bases** : `product_id` est un lien logique vérifié par les API
  (consigne du projet). C'est pour cela qu'un produit déjà commandé est **archivé** et non supprimé.

## Moindre privilège

| Compte Mongo | Droits | Utilisé par |
|---|---|---|
| root (`MONGO_ROOT_USER`) | administration | `python market.py seed`, `verify-catalog`, mongo-express |
| `svc_catalog` | `readWrite` sur la **seule** base `catalog` | `catalog-service` |

## Preuves

```bash
python market.py verify-catalog   # 9 / 9 invariants (format product_id, index, prix, validation, recherche)
python market.py mongosh          # terminal MongoDB avec le rôle svc_catalog
```
