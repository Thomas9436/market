// Invariants du catalogue MongoDB — pendant de data/postgres/tests/verify.sql.
// Aucune écriture conservée : le document de test est supprimé à la fin.
// Lancé par `python market.py verify-catalog` (et par ci/test.sh).
const catalog = db.getSiblingDB("catalog");
const produits = catalog.products;
const results = [];
const check = (categorie, test, ok, detail) => results.push({ categorie, test, ok, detail });

// 1. des produits sont chargés
const total = produits.countDocuments();
check("volumes", "des produits sont chargés", total > 0, `${total} produit(s)`);

// 2. product_id entier positif, comme INTEGER côté PostgreSQL
const malFormes = produits.countDocuments({
  $or: [{ product_id: { $not: { $type: "int" } } }, { product_id: { $lte: 0 } }],
});
check("cohérence", "product_id entier positif", malFormes === 0, `${malFormes} identifiant(s) hors format`);

// 3. unicité de product_id, sku et slug (index uniques)
const indexes = produits.getIndexes().map((i) => i.name);
const uniques = ["uq_product_id", "uq_sku", "uq_slug"].filter((n) => indexes.includes(n));
check("index", "product_id, sku et slug sont uniques", uniques.length === 3, uniques.join(", ") || "aucun");

// 3 bis. idempotence de createProduct : c'est l'index unique partiel sur
// creation.requestId qui empêche deux produits pour une même clé d'appel.
check("index", "requestId unique (idempotence de createProduct)",
      indexes.includes("uq_creation_request"), indexes.join(", "));

// 4. index texte présent (recherche de l'onglet Catalogue)
check("index", "index texte nom/marque/description", indexes.includes("txt_search"), indexes.join(", "));

// 5. prix en centimes : entiers positifs
const prixInvalides = produits.countDocuments({
  $or: [{ price_cents: { $lt: 0 } }, { price_cents: { $type: "double" } }]
});
check("contraintes", "prix en centimes entiers et positifs", prixInvalides === 0, `${prixInvalides} prix invalide(s)`);

// 6. statut et archivage cohérents
const archiveSansDate = produits.countDocuments({ status: "inactive", archived_at: null });
check("cohérence", "tout produit archivé a une date d'archivage", archiveSansDate === 0,
      `${archiveSansDate} produit(s) inactive sans archived_at`);
const actifAvecDate = produits.countDocuments({ status: "active", archived_at: { $ne: null } });
check("cohérence", "aucun produit actif n'a de date d'archivage", actifAvecDate === 0,
      `${actifAvecDate} produit(s) active avec archived_at`);

// 7. la validation JSON Schema refuse bien un document invalide
let refuse = false;
let detailRefus = "accepté !";
try {
  produits.insertOne({ product_id: "INVALIDE", sku: "X", name: "x", slug: "x", brand: "x",
                       category: "x", price_cents: NumberInt(-1), currency: "EUR",
                       status: "actif", attributes: {} });
  produits.deleteOne({ product_id: "INVALIDE" });
} catch (err) {
  refuse = true;
  detailRefus = "refusé par la validation";
}
check("contraintes", "un document hors schéma est refusé", refuse, detailRefus);

// 8. compteur des product_id : jamais en retard sur le catalogue, sinon la
// prochaine création heurterait l'index unique uq_product_id.
const compteur = catalog.counters.findOne({ _id: "product_id" });
const [plusHaut] = produits.find({}, { product_id: 1 }).sort({ product_id: -1 }).limit(1).toArray();
const maxId = plusHaut ? plusHaut.product_id : 0;
check("cohérence", "compteur product_id au moins égal au plus grand identifiant",
      compteur !== null && compteur.value >= maxId,
      compteur === null ? "compteur absent" : `compteur ${compteur.value} / max ${maxId}`);

// 9. aucune création restée en attente : un produit `creation.pending` est
// invisible en lecture, donc une saga interrompue ne se voit QUE par ce test.
const enAttente = produits.countDocuments({ "creation.pending": true });
check("cohérence", "aucune création en attente de confirmation du Stock", enAttente === 0,
      `${enAttente} produit(s) en attente`);

// 10. la recherche plein texte répond
const trouves = produits.find({ $text: { $search: "casque" } }).limit(5).toArray().length;
check("index", "la recherche plein texte renvoie des résultats", trouves > 0, `${trouves} résultat(s)`);

print("");
print(" #  | catégorie   | résultat | test");
print("----+-------------+----------+--------------------------------------------------");
results.forEach((r, i) => {
  print(
    `${String(i + 1).padStart(3)} | ${r.categorie.padEnd(11)} | ${(r.ok ? "PASS" : "FAIL").padEnd(8)} | ${r.test} — ${r.detail}`
  );
});
const reussis = results.filter((r) => r.ok).length;
print("");
print(`${reussis} / ${results.length} tests réussis`);
if (reussis !== results.length) {
  throw new Error("Des invariants du catalogue ont échoué (voir le tableau ci-dessus).");
}
