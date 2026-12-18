# PostgreSQL 16 ✅

Base transactionnelle du projet (volet 1). Conteneur `postgres` (image officielle `postgres:16-alpine`) :
ce dossier contient **tout ce qui est monté dedans**, pas de code applicatif.

- `init/` — exécuté **une seule fois**, au premier démarrage du volume, dans l'ordre numérique :
  rôles et bases (`00`), extensions (`01`), schémas `orders` / `inventory` / `payments` / `auth` / `ops`
  (`10`→`50`), droits (`90_grants.sql`), partitions initiales (`99_bootstrap.sql`).
- `sql/explain_demo.sql` — démonstration index + `EXPLAIN` avant/après (`python market.py explain`).
- `scripts/` — `backup.sh` et `restore_test.sh` (sauvegarde **et restauration testée**, exigence du volet 1).
- `tests/order_rollback.sql` — atomicité d'une commande : on insère l'en-tête et une première ligne
  valides, puis une ligne qui viole la contrainte de quantité, et on vérifie que le `ROLLBACK` efface
  **tout**, pas seulement la ligne fautive. Lancé par `python market.py verify`.

Base : `market`. 5 schémas, un **rôle par service** (`svc_orders`,
`svc_inventory`, `svc_payments`, `svc_auth`, `svc_batch`, `grafana_reader`, `monitoring`).
Détail des tables : [`../../docs/data-model/postgresql.md`](../../docs/data-model/postgresql.md).

Pour un changement de schéma, tenir à jour les droits dans `90_grants.sql`, le modèle de
données et les contrôles de `tests/verify.sql`. Appliquer la migration prévue sur un volume
existant. La commande `python market.py reset` recrée les volumes locaux.

## Migration des lignes de commande

Sur un volume PostgreSQL existant, lancer cette migration depuis la racine du dépôt avant
de relancer l'import batch de `order_items` :

```bash
docker compose exec -T postgres sh -ec '
  psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d market \
    -f /docker-entrypoint-initdb.d/11_order_items_updated_at.sql
'
```

La migration peut être rejouée. Elle initialise la date de modification des lignes existantes,
puis un trigger la met à jour lors des modifications. Un volume neuf exécute ce fichier
pendant l'initialisation.

- **Étape du projet :** 1 ✅
