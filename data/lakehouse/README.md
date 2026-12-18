# Data Lake / Lakehouse

Zones raw → staging → curated → consumption sur MinIO, tables Delta.

- **Technologie :** Spark + Delta Lake
- **Étape du projet :** 6 (voir le README principal, section « Où en est le projet »)

Les **règles de passage entre les quatre zones** — ce qu'on a le droit d'y mettre, ce qui y est
interdit, quel job écrit quoi — sont décidées et justifiées dans
[ADR-004](../../docs/adr/ADR-004-minio-delta-lake-quatre-zones.md). Elles ne sont pas des intentions :
les jobs les appliquent (quarantaine **bloquante**, courriel supprimé dès `staging`).

Sous-dossiers : `quality/` (contrôles, quarantaine, [rapport](quality/rapport-qualite-datalake.md)),
`catalog/` (catalogue de données : origine, responsable, fraîcheur). Les jobs eux-mêmes sont dans
[`../batch/spark/`](../batch/spark) (batch) et [`../streaming/spark-jobs/`](../streaming/spark-jobs)
(flux). Les données vivent dans MinIO ([`../minio/`](../minio)), jamais dans le dépôt.

| Preuve attendue par le volet 2 | Commande |
|---|---|
| Chaîne complète raw → staging → curated → consumption, ventes rapprochées avec PostgreSQL | `python market.py lake-run` |
| **Time-travel Delta** sur une vraie table, après un vrai mouvement de stock | `python market.py time-travel` |
| **Catalogue de données** : origine, responsable, fraîcheur mesurée sur les tables | `python market.py catalog` |
| Ingestion **streaming** dans les mêmes zones (watermark, dédup, checkpoint) | `python market.py stream-stock` |

## Exécuter le batch en une commande

Depuis la racine du dépôt, sur la branche qui contient les jobs du Lakehouse,
avec Docker Compose démarré, Python 3 et OpenSSL disponibles :

```bash
python3 market.py lake-run
```

La commande complète les secrets locaux et crée les clés si nécessaire.
Elle démarre PostgreSQL, applique la migration idempotente de `order_items`,
charge les données de démonstration si la base est vide et initialise les
quatre buckets MinIO. Aucun fichier de secrets du binôme n'est nécessaire.
Sur un premier lancement, prévoir le téléchargement des images et des
dépendances Spark. Sur Windows, lancer depuis WSL ou utiliser `python` si
c'est le nom de la commande disponible.

| Étape | Sorties |
|---|---|
| 1. Import JDBC des six tables | `raw/postgres/` |
| 2. Clients, stock, entrepôts, commandes, lignes et paiements | `staging/postgres/`, `curated/postgres/` et les tables de quarantaine |
| 3. Remplissage des entrepôts et ventes Gross | `consumption/postgres/warehouse-fill/` et `consumption/postgres/gross-sales-*/` |
| 4. Rapprochement indépendant | Comparaison par jour entre la requête exécutée dans PostgreSQL et la table Delta `gross-sales-daily` |

Le résultat attendu se termine par `PASS : ventes brutes PostgreSQL et MinIO
identiques pour chaque jour.` En cas d'écart, la commande affiche les journées
à examiner et échoue. Pour une recette reproductible, éviter de modifier les
commandes et les paiements pendant l'import et le rapprochement. Les chiffres
dépendent des données locales. La commande relance les jobs batch et conserve
les volumes. La chaîne Kafka se lance séparément.

## Chaîne logistique

| Zone | Données |
|---|---|
| `raw` | `inventory-events/` contient les messages Kafka d'origine. |
| `staging` | `quarantine/inventory-events/` et `quality-reports/inventory-events/` conservent les rejets et les compteurs. |
| `curated` | `inventory-fill-rates/` contient l'historique des événements acceptés sous forme de table Delta. |
| `consumption` | `inventory-current/` contient la dernière ligne valide de chaque entrepôt au format Parquet. |

Une fois l'ingestion Kafka démarrée, lancer le calcul logistique depuis la racine du dépôt.
Ce job réutilise le checkpoint existant et initialise les deux sorties depuis `raw` si elles
manquent.

```bash
docker compose run --rm --name market-logistics-quality \
  -v "$PWD/data/streaming/spark-jobs:/work:ro" \
  --entrypoint /opt/spark/bin/spark-submit spark-minio \
  --master 'local[2]' --conf spark.jars.ivy=/tmp/.ivy2 \
  --packages io.delta:delta-spark_2.12:3.2.1 /work/inventory_raw_to_staging.py
```

Le Dashboard API lit l'état courant dans `consumption`. Le job maintient aussi le snapshot
`staging/inventory-current/`, utilisable en local avec `DASHBOARD_INVENTORY_BUCKET=staging`.
Les vérifications sont détaillées dans le [rapport qualité](quality/rapport-qualite-datalake.md).
