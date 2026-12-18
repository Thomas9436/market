#!/usr/bin/env bash
# Restauration TESTÉE du catalogue MongoDB (volet 1) — pendant de
# data/postgres/scripts/restore_test.sh pour PostgreSQL.
#
# S'exécute DANS le conteneur mongodb (lancé par `python market.py restore-test`),
# où mongosh, mongodump et mongorestore sont déjà présents et où les identifiants
# arrivent par les variables d'environnement du service : aucun secret en argument.
#
# Le test ne se contente pas de restaurer : il compare les documents, les index et
# les options de collection entre la source et la copie restaurée, puis supprime la
# base temporaire. Un écart fait échouer la commande.
set -euo pipefail

source_db="$MONGO_INITDB_DATABASE"
test_db="market_restore_test_$(date +%s)_$$"
archive=$(mktemp)

# `--option=valeur` partout : un mot de passe commençant par un tiret serait sinon
# pris pour une option par mongosh, mongodump et mongorestore.
mongo() {
  mongosh --quiet --username="$MONGO_INITDB_ROOT_USERNAME" \
    --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase=admin "$@"
}

cleanup() {
  rm -f "$archive"
  mongo "$test_db" --eval 'db.dropDatabase().ok' >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "▶ Vérification du catalogue source"
mongo "$source_db" --eval 'if (db.products.countDocuments() === 0) throw new Error("Catalogue vide")'

echo "▶ Sauvegarde de ${source_db}.products"
mongodump --username="$MONGO_INITDB_ROOT_USERNAME" \
  --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase=admin \
  --db="$source_db" --collection=products --archive="$archive" --gzip

echo "▶ Restauration dans la base temporaire ${test_db}"
mongorestore --username="$MONGO_INITDB_ROOT_USERNAME" \
  --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase=admin \
  --archive="$archive" --gzip --nsInclude="$source_db.products" \
  --nsFrom="$source_db.products" --nsTo="$test_db.products" --stopOnError

echo "▶ Comparaison source / restauration (documents, index, options)"
export RESTORE_SOURCE="$source_db" RESTORE_TARGET="$test_db"
mongo "$test_db" --eval '
const verify = require("node:assert/strict");
const source = db.getSiblingDB(process.env.RESTORE_SOURCE);
const restored = db.getSiblingDB(process.env.RESTORE_TARGET);
const sourceProducts = source.products.find().sort({product_id: 1}).toArray();
const restoredProducts = restored.products.find().sort({product_id: 1}).toArray();
// relaxed:false — les types BSON (entiers, décimaux, dates) doivent être
// identiques, pas seulement les valeurs affichées.
const strict = {relaxed: false};
verify.equal(EJSON.stringify(sourceProducts, null, 0, strict),
             EJSON.stringify(restoredProducts, null, 0, strict),
             "Les documents restaurés diffèrent");
const nettoyer = (c) => c.getIndexes().map(({ns, ...index}) => index)
                         .sort((a, b) => a.name.localeCompare(b.name));
verify.deepEqual(nettoyer(source.products), nettoyer(restored.products),
                 "Les index restaurés diffèrent");
verify.deepEqual(source.getCollectionInfos({name: "products"})[0].options,
                 restored.getCollectionInfos({name: "products"})[0].options,
                 "Les options restaurées diffèrent");
print(`PASS: ${restoredProducts.length} produits, ${nettoyer(restored.products).length} index et options identiques`);
'
