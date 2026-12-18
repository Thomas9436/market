// Collection `catalog.products` : validation, index. Rejoué uniquement au PREMIER
// démarrage du volume (docker-entrypoint-initdb.d), comme l'init PostgreSQL.
// product_id est la source unique partagée avec PostgreSQL : ENTIER positif
// (voir data/generator/market_seed/catalog.py), aligné sur INTEGER côté SQL.
const catalog = db.getSiblingDB("catalog");

const validator = {
  $jsonSchema: {
    bsonType: "object",
    required: [
      "product_id",
      "sku",
      "name",
      "slug",
      "brand",
      "category",
      "price_cents",
      "currency",
      "status",
      "attributes"
    ],
    properties: {
      product_id: { bsonType: "int", minimum: 1 },
      sku: { bsonType: "string", minLength: 1 },
      name: { bsonType: "string", minLength: 1, maxLength: 120 },
      slug: { bsonType: "string", minLength: 1 },
      brand: { bsonType: "string", minLength: 1 },
      category: { bsonType: "string", minLength: 1 },
      subcategory: { bsonType: "string" },
      description: { bsonType: "string" },
      // Montants en CENTIMES (entiers) dans les deux bases : aucun flottant.
      price_cents: { bsonType: "int", minimum: 0 },
      currency: { enum: ["EUR"] },
      status: { enum: ["active", "inactive"] },
      // Schéma libre : c'est la raison du choix de MongoDB (ADR-003).
      attributes: { bsonType: "object" },
      tags: { bsonType: "array", items: { bsonType: "string" } },
      rating: {
        bsonType: "object",
        properties: {
          // "number" et non "double" : 4.0 arrive en entier, 4.2 en double, et
          // la note n'a pas de raison d'imposer l'un ou l'autre.
          average: { bsonType: "number", minimum: 0, maximum: 5 },
          count: { bsonType: "int", minimum: 0 }
        }
      },
      popularity: { bsonType: "number", minimum: 0 },
      created_at: { bsonType: "date" },
      updated_at: { bsonType: "date" },
      // Produit déjà commandé : archivé (status inactive), jamais supprimé.
      archived_at: { bsonType: ["date", "null"] },
      // Idempotence de createProduct (absent des 300 produits du seed) :
      // requestId = clé de l'appelant, signature = empreinte de la demande,
      // pending = true tant que le Stock n'a pas confirmé la ligne.
      creation: {
        bsonType: "object",
        required: ["requestId", "signature", "pending"],
        properties: {
          requestId: { bsonType: "string", pattern: "^[A-Za-z0-9_-]{1,128}$" },
          signature: { bsonType: "string", minLength: 1 },
          pending: { bsonType: "bool" }
        }
      }
    }
  }
};

if (catalog.getCollectionInfos({ name: "products" }).length === 0) {
  catalog.createCollection("products", {
    validator,
    validationLevel: "strict",
    validationAction: "error"
  });
} else {
  catalog.runCommand({
    collMod: "products",
    validator,
    validationLevel: "strict",
    validationAction: "error"
  });
}

catalog.products.createIndex({ product_id: 1 }, { unique: true, name: "uq_product_id" });
catalog.products.createIndex({ sku: 1 }, { unique: true, name: "uq_sku" });
catalog.products.createIndex({ slug: 1 }, { unique: true, name: "uq_slug" });
// Index TEXTE (exigence du volet 1) : recherche plein texte nom + description.
catalog.products.createIndex(
  { name: "text", description: "text", brand: "text" },
  { name: "txt_search", weights: { name: 10, brand: 5, description: 1 }, default_language: "french" }
);
catalog.products.createIndex({ category: 1, status: 1 }, { name: "idx_category_status" });
catalog.products.createIndex({ status: 1, popularity: -1 }, { name: "idx_status_popularity" });
// Index UNIQUE PARTIEL sur la clé d'idempotence : c'est lui qui garantit qu'un
// même requestId ne peut pas créer deux produits, même sur deux appels
// simultanés. Partiel parce que les produits du seed n'ont pas de `creation`
// (un index unique ordinaire les verrait tous comme un doublon de `null`).
catalog.products.createIndex(
  { "creation.requestId": 1 },
  {
    name: "uq_creation_request",
    unique: true,
    partialFilterExpression: { "creation.requestId": { $type: "string" } }
  }
);
// Les produits en attente de confirmation du Stock : sert la reprise et la
// supervision (un produit qui y reste longtemps est une saga interrompue).
catalog.products.createIndex(
  { "creation.pending": 1 },
  { name: "idx_creation_pending", partialFilterExpression: { "creation.pending": true } }
);

// Compteur des product_id : incrémenté ATOMIQUEMENT par le service à chaque
// création. Démarre à 0 ; `python market.py seed` le recale sur les 300 produits.
catalog.counters.updateOne(
  { _id: "product_id" },
  { $setOnInsert: { value: 0 } },
  { upsert: true }
);

print("01_catalog : collection products, validation, 8 index et compteur product_id prêts.");
