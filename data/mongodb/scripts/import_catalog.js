// Chargement du catalogue dans MongoDB depuis le fichier produit par le
// générateur (data/seed/catalog_products.json, monté sur /seed).
// Appelé par `python market.py seed` : idempotent (upsert par product_id), donc
// rejouable sans créer de doublon. `--eval "var FORCE=true"` réécrit tout.
const catalog = db.getSiblingDB("catalog");
const FILE = "/seed/catalog_products.json";
const force = typeof FORCE !== "undefined" && FORCE;

const existing = catalog.products.countDocuments();
if (existing > 0 && !force) {
  print(`import_catalog : ${existing} produit(s) déjà présents, rien à faire (seed --force pour écraser).`);
} else {
  let raw;
  try {
    // mongosh est un shell Node : `cat()` de l'ancien shell n'existe plus.
    raw = require("fs").readFileSync(FILE, "utf8");
  } catch (err) {
    throw new Error(
      `${FILE} introuvable : lancez « python market.py seed » (le générateur l'écrit dans data/seed/).`
    );
  }
  const products = JSON.parse(raw);
  if (!Array.isArray(products) || products.length === 0) {
    throw new Error(`${FILE} est vide ou mal formé.`);
  }

  // Deux conversions indispensables :
  //  * les dates du JSON sont des chaînes ISO, la validation attend des dates ;
  //  * tout nombre JSON devient un double en JavaScript, alors que le schéma
  //    exige des entiers 32 bits (bsonType "int") pour product_id et les centimes.
  const toDate = (v) => (v ? new Date(v) : null);
  const operations = products.map((p) => {
    const doc = Object.assign({}, p, {
      product_id: NumberInt(p.product_id),
      price_cents: NumberInt(Math.round(p.price_cents)),
      popularity: Number(p.popularity),
      created_at: toDate(p.created_at),
      updated_at: toDate(p.updated_at),
      archived_at: toDate(p.archived_at)
    });
    if (doc.rating) {
      doc.rating = { average: Number(doc.rating.average), count: NumberInt(Math.round(doc.rating.count)) };
    }
    return {
      replaceOne: { filter: { product_id: doc.product_id }, replacement: doc, upsert: true }
    };
  });

  if (force) {
    const deleted = catalog.products.deleteMany({}).deletedCount;
    print(`import_catalog : ${deleted} produit(s) supprimé(s) (--force).`);
  }
  const res = catalog.products.bulkWrite(operations, { ordered: false });
  print(`import_catalog : ${res.upsertedCount + res.modifiedCount + res.matchedCount} produit(s) chargés.`);
}

// Le compteur des product_id doit suivre : ce script écrit les produits SANS
// passer par le service, qui sinon repartirait de 0 et heurterait l'index unique
// à la première création. $max : jamais de recul, donc rejouable sans risque.
const [plusHaut] = catalog.products
  .find({}, { product_id: 1 })
  .sort({ product_id: -1 })
  .limit(1)
  .toArray();
catalog.counters.updateOne(
  { _id: "product_id" },
  { $max: { value: NumberInt(plusHaut ? plusHaut.product_id : 0) } },
  { upsert: true }
);
const compteur = catalog.counters.findOne({ _id: "product_id" });

const total = catalog.products.countDocuments();
const actifs = catalog.products.countDocuments({ status: "active" });
print(`import_catalog : ${total} produit(s) dans catalog.products (${actifs} actifs).`);
print(`import_catalog : compteur product_id à ${compteur.value} (prochaine création : ${compteur.value + 1}).`);
