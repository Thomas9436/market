// Moindre privilège, comme les rôles PostgreSQL : catalog-service se connecte
// avec `svc_catalog`, qui ne peut lire et écrire QUE la base `catalog`.
// Le compte root (MONGO_INITDB_ROOT_*) ne sert qu'à l'administration et au seed.
const password = process.env.MONGO_SVC_CATALOG_PASSWORD;
if (!password) {
  throw new Error("MONGO_SVC_CATALOG_PASSWORD absente : lancez « python market.py env ».");
}

const catalog = db.getSiblingDB("catalog");
const existing = catalog.getUsers({ filter: { user: "svc_catalog" } }).users;

if (existing.length === 0) {
  catalog.createUser({
    user: "svc_catalog",
    pwd: password,
    roles: [{ role: "readWrite", db: "catalog" }]
  });
  print("02_app_user : utilisateur svc_catalog créé (readWrite sur catalog).");
} else {
  catalog.updateUser("svc_catalog", { pwd: password, roles: [{ role: "readWrite", db: "catalog" }] });
  print("02_app_user : utilisateur svc_catalog mis à jour.");
}
