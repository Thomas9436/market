# ADR-003 — MongoDB pour le catalogue produits (API GraphQL)

- **Statut :** acceptée
- **Date :** 2026-11-23
- **Volet :** 1 (stockage NoSQL) — conséquences sur le volet 3 (API GraphQL)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-001](ADR-001-postgresql-donnees-transactionnelles.md) (PostgreSQL pour le
  transactionnel), [ADR-008](ADR-008-nodejs-services.md) (microservices Node.js + TypeScript)

## Contexte

Le catalogue contient ~300 produits répartis en catégories qui n'ont **pas les mêmes
caractéristiques** : un casque a une autonomie et un type de connexion, un écran une diagonale et une
dalle, un vêtement une taille et une couleur. Le sujet impose par ailleurs que « tout ce qui concerne
les produits » soit dans MongoDB, et que l'API du catalogue soit en **GraphQL** avec un contrôle de rôle
par requête et par mutation.

Trois contraintes structurent la décision :

1. Les commandes et le stock, eux, exigent des garanties ACID et vivent dans PostgreSQL (ADR-001). Le
   `product_id` doit donc être **partagé** entre les deux bases.
2. L'écran Catalogue du dashboard a besoin d'une **recherche plein texte** (nom, marque, description) et
   d'un filtrage par catégorie et statut.
3. Un produit déjà commandé ne doit jamais disparaître : l'historique des commandes conserve son
   `product_id` et le nom du produit au moment de l'achat (`product_name_snapshot`).

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| **MongoDB + validation JSON Schema** (retenue) | Caractéristiques libres par catégorie sans migration ; index texte intégré ; validation serveur quand même ; consigne du sujet | Pas de transaction entre les deux bases ; le lien `product_id` doit être vérifié par le code |
| PostgreSQL avec une colonne `JSONB` | Une seule base, transactions possibles | Ne répond pas à la consigne (catalogue = MongoDB) et ne démontre pas le volet NoSQL ; recherche plein texte à construire |
| Table par catégorie en PostgreSQL | Typage fort | Une migration par nouvelle catégorie : exactement le problème qu'on veut éviter |

## Décision

Le catalogue est une base MongoDB `catalog`, collection `products`, exposée **uniquement** par
`catalog-service` en GraphQL (Apollo Server sur Fastify, Node 22 + TypeScript, cf. ADR-008).

Règles retenues :

- **`product_id` entier positif**, produit par `data/generator/market_seed/catalog.py` qui reste
  la **source unique** : le même identifiant existe dans MongoDB et dans PostgreSQL
  (`orders.order_items.product_id`, `inventory.stock.product_id`, `INTEGER` avec `CHECK > 0`). C'est un
  **lien logique**, jamais une clé étrangère : aucune jointure entre les deux bases n'est possible, la
  cohérence est vérifiée par les API.
- **Validation JSON Schema stricte** côté serveur (`validationLevel: strict`,
  `validationAction: error`) : champs obligatoires, `price_cents` **entier en centimes**,
  `status ∈ {active, inactive}`, `attributes` libre. Le schéma souple ne veut pas dire « aucune règle ».
- **Index** : unicité sur `product_id`, `sku`, `slug` ; index **texte** pondéré (nom 10, marque 5,
  description 1) ; `(category, status)` et `(status, popularity)` pour les écrans et les tris ;
  **unique partiel** sur `creation.requestId` (idempotence, voir plus bas) et partiel sur
  `creation.pending` (créations interrompues).
- **Les `product_id` sont attribués par un compteur** (`catalog.counters`, document
  `{_id: "product_id"}`), incrémenté **atomiquement** (`$inc`) à chaque création. Un
  `max(product_id) + 1` serait sujet aux courses : deux créations simultanées tireraient le même
  numéro. Le compteur est recalé (`$max`, jamais de recul) par le seed et au démarrage du service,
  parce que les 300 produits sont écrits directement dans MongoDB sans passer par l'API.
- **Moindre privilège** comme pour PostgreSQL : le service se connecte avec l'utilisateur Mongo
  `svc_catalog` (`readWrite` sur la seule base `catalog`), jamais avec le compte root.
- **Archivage et non suppression** : `archiveProduct` passe `status` à `inactive` et date
  `archived_at`. La suppression définitive (`deleteProduct`, rôle `admin`) demande d'abord au Stock de
  supprimer les lignes de stock : s'il répond **409** (mouvements ou réservations existants), la
  suppression est refusée (erreur `PRODUCT_HAS_HISTORY`).
- **Création d'un produit = saga courte et IDEMPOTENTE**, en deux temps :
  1. le document est écrit avec `creation.pending = true`. Il réserve déjà son `product_id`, son
     `sku` et son `slug`, mais il est **invisible en lecture** (toutes les requêtes métier portent
     le filtre `creation.pending: {$ne: true}`) : pas de produit commandable sans ligne de stock ;
  2. `POST /v1/inventory` sur le Stock avec le jeton technique, puis le produit est **publié**.

  L'appelant fournit une clé `requestId` (index **unique partiel** sur `creation.requestId`). Rejouer
  avec la même clé ne crée jamais un second produit : la création déjà confirmée est renvoyée telle
  quelle, une création interrompue **reprend** à l'étape 2, et la même clé avec des données
  différentes est refusée (`REQUEST_ID_REUSED`). Une empreinte des données (`creation.signature`)
  sert à cette dernière détection.

  **Pourquoi la reprise plutôt qu'une compensation systématique** : supprimer le produit dès que le
  Stock bronche détruit le travail fait pour une panne qui peut être passagère, et laisse l'appelant
  sans moyen sûr de réessayer. Ici une panne du Stock (503, circuit ouvert, timeout) laisse le
  produit en attente et le rejeu le termine. Seul un refus **définitif** — entrepôt inconnu, `404`,
  que le catalogue traduit en `BAD_USER_INPUT` — supprime le document en attente et libère son
  identifiant et son SKU, puisque rejouer n'y changerait rien.

## Conséquences

**Positives**

- Ajouter une catégorie avec de nouvelles caractéristiques ne demande aucune migration.
- La recherche de l'onglet Catalogue est servie par un index texte, pas par un `LIKE` en mémoire.
- Le catalogue est réellement isolé : `catalog-service` est le seul à lire MongoDB, et il n'a aucun
  accès aux schémas PostgreSQL métier (son rôle `svc_catalog` ne peut qu'insérer dans `ops.app_logs`).

**Négatives, assumées**

- **Aucune transaction entre MongoDB et PostgreSQL** : la cohérence produit ↔ stock repose sur la saga
  décrite ci-dessus et sur ses compensations, pas sur un commit à deux phases.
- Le `product_id` peut théoriquement exister d'un côté et pas de l'autre ; c'est pour cela que la saga
  compense, que le Stock refuse les suppressions à historique, et que `verify.sql` vérifie les
  invariants côté PostgreSQL.
- Deux technologies de base à exploiter et à sauvegarder (la sauvegarde MongoDB reste à ajouter :
  `mongodump` dans `market.py backup`).

## Plan B

Si MongoDB posait un problème de démarrage ou d'exploitation en local, le repli est une table
`catalog.products` en PostgreSQL avec une colonne `attributes JSONB` et un index GIN : le contrat
GraphQL et les résolveurs ne changent pas, seule la couche `repositories/` est réécrite (c'est
précisément ce que permet le découpage imposé par ADR-008). Le volet NoSQL serait alors démontré
ailleurs — ce qui est un recul fonctionnel, donc ce plan n'est envisagé qu'en dernier recours.

## Suivi

- Version de MongoDB **épinglée à une version de patch** (`mongo:8.0.18`) : les images `8.0`
  jusqu'à 8.0.17 refusent de démarrer sur les noyaux Linux ≥ 6.19
  ([SERVER-121912](https://jira.mongodb.org/browse/SERVER-121912)).
- Sauvegarde/restauration MongoDB à ajouter à `market.py` (`backup`, `restore-test`) pour le volet 1.
