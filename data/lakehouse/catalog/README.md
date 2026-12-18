# Catalogue de données Market

> **Le catalogue n'est plus tenu à la main.** `python market.py catalog` le reconstruit :
> la description, la source et le responsable de chaque jeu viennent du fichier versionné
> [`datasets.json`](datasets.json) ; la **fraîcheur** (version Delta, date du dernier commit,
> nombre de lignes, nombre de colonnes) est **mesurée sur les tables elles-mêmes** par
> [`data_catalog.py`](../../batch/spark/data_catalog.py). Le résultat est publié dans
> `consumption/catalog/data-catalog.json` et recopié dans
> [`docs/evidence/data_catalog.txt`](../../../docs/evidence/data_catalog.txt).
>
> Le job balaie aussi les quatre buckets : **toute table Delta publiée mais absente de
> `datasets.json` est signalée**. Ajouter un jeu de données au Lakehouse, c'est ajouter son
> entrée dans `datasets.json` — sinon le catalogue le dénonce.
>
> Les tableaux ci-dessous restent la lecture d'ensemble, pour comprendre la chaîne sans
> lancer Spark. Les dates de mise à jour, elles, ne sont lisibles que dans le catalogue généré.

Les chemins MinIO sont indiqués sous la forme `bucket/chemin`. Le responsable
métier valide la signification des données et des indicateurs. L'équipe
Lakehouse maintient les jobs Spark et la publication des tables. Les
responsabilités ci-dessous sont attribuées par rôle pour pouvoir être reprises
par un autre membre de l'équipe.

## Tables issues de PostgreSQL

Chaque table possède une version Delta dans `raw/postgres/<table>/`,
`staging/postgres/<table>/` et `curated/postgres/<table>/`. Le job
[d'import JDBC](../../batch/spark/postgres_to_raw.py) alimente `raw`. Les jobs
indiqués ci-dessous publient les deux zones suivantes. En l'état, ces jobs sont
déclenchés à la demande. Chaque zone a sa propre date de mise à jour.

| Table | Source et contenu | Responsable métier | Job de publication |
|---|---|---|---|
| `warehouses` | `inventory.warehouses`, identité, capacité et seuil d'alerte de chaque entrepôt. | Stock et logistique | [Stock](../../batch/spark/stock_lakehouse.py) |
| `stock` | `inventory.stock`, quantités physiques, réservées et disponibles par produit et entrepôt. | Stock et logistique | [Stock](../../batch/spark/stock_lakehouse.py) |
| `customers` | `orders.customers`, un client par ligne. Dès `staging`, `email_code` remplace le courriel. Les autres données personnelles restent présentes. | Commandes | [Staging](../../batch/spark/customers_raw_to_staging.py), [curated](../../batch/spark/customers_staging_to_curated.py) |
| `orders` | `orders.orders`, en-têtes de commande identifiés par `order_id` et `created_at`. | Commandes | [Commandes](../../batch/spark/orders_lakehouse.py) |
| `order_items` | `orders.order_items`, produits, quantités, prix et entrepôts des lignes de commande. | Commandes | [Lignes et paiements](../../batch/spark/order_items_payments_lakehouse.py) |
| `payments` | `payments.payments`, montants, états et dates de traitement des paiements. | Paiements | [Lignes et paiements](../../batch/spark/order_items_payments_lakehouse.py) |

## Jeux de données publiés

| Jeu de données | Source et contenu | Responsable métier | Mode et date de mise à jour |
|---|---|---|---|
| `consumption/postgres/warehouse-fill/` | `curated` stock et entrepôts. Une ligne par entrepôt actif, avec taux de remplissage et statut. | Stock et logistique | Batch à la demande. Dernier commit Delta du [job stock](../../batch/spark/stock_lakehouse.py). |
| `consumption/postgres/gross-sales-lines/` | `curated` commandes, lignes et paiements. Lignes de vente éligibles pour le filtrage et le comptage distinct des commandes. | Analyse des ventes | Batch à la demande. Dernier commit Delta du [job Gross](../../batch/spark/gross_sales_consumption.py). |
| `consumption/postgres/gross-sales-daily/` | Lignes Gross agrégées par date de paiement à Paris. Montant en centimes, commandes distinctes et unités. | Analyse des ventes | Batch à la demande. Dernier commit Delta du job Gross. |
| `consumption/postgres/gross-sales-by-product-warehouse/` | Lignes Gross agrégées par date, produit et entrepôt. Pour un total filtré, recompter les commandes distinctes depuis les lignes. | Analyse des ventes | Batch à la demande. Dernier commit Delta du job Gross. |
| `consumption/postgres/gross-sales-reconciliation/` | Commandes éligibles présentant un écart de montant ou un problème d'attribution. | Analyse des ventes et paiements | Batch à la demande. Dernier commit Delta du job Gross. |
| `raw/inventory-events/` | Messages du topic Kafka de test des instantanés d'inventaire. | Stock et logistique | Micro-lots pendant l'exécution du [job d'ingestion](../../streaming/spark-jobs/inventory_kafka_to_raw.py). Consulter la dernière écriture du flux. |
| `staging/inventory-fill-rates/`, `staging/inventory-current/` | Événements valides issus de `raw/inventory-events/` et calcul de l'état courant. | Stock et logistique | Micro-lots pendant l'exécution du [job logistique](../../streaming/spark-jobs/inventory_raw_to_staging.py). |
| `curated/inventory-fill-rates/` | Historique Delta des événements d'inventaire valides. | Stock et logistique | Dernier commit Delta du job logistique. |
| `consumption/inventory-current/` | Dernier état valide par entrepôt, lu par l'API logistique. | Stock et logistique | Dernière modification des objets Parquet publiés par le job logistique. |
| `raw/order-events/` | Événements du topic `market.orders.events` (relais de l'outbox d'`orders-service`), tels que livrés, doublons compris. | Commandes | Dernier commit Delta du [job d'ingestion](../../streaming/spark-jobs/orders_kafka_to_raw.py). |
| `staging/orders-live/` | Registre dédoublonné des commandes créées (une ligne par `order_id`) : socle rejouable du relevé horaire. | Commandes | Dernier commit Delta du [job de la Vue d'ensemble](../../streaming/spark-jobs/orders_stream_overview.py). |
| `consumption/overview/orders-hourly/` | Commandes, chiffre d'affaires, unités et panier moyen par heure UTC, **recalculés** depuis le registre à chaque passage. | Commandes | Dernier commit Delta du job de la Vue d'ensemble. |
| `consumption/overview/summary.json` | Chiffres du jour servis par l'API Dashboard (`GET /v1/dashboard/summary`) : ventes par jour issues de `gross-sales-daily`, santé du stock issue du `curated` stock, entrepôts saturés issus de `warehouse-fill`. Porte sa propre date de publication (`generated_at`). | Analyse des ventes, stock et logistique | Calcul à la demande. Dernière modification de l'objet JSON du [job de synthèse](../../batch/spark/overview_summary.py). |
| `consumption/overview/orders-hourly.json` | Relevé horaire servi par `GET /v1/dashboard/overview/orders` (heure UTC, nombre de commandes). | Commandes | Calcul à la demande. Dernière modification de l'objet JSON du [job de la Vue d'ensemble](../../streaming/spark-jobs/orders_stream_overview.py). |

Les [contrôles et quarantaines](../quality/rapport-qualite-datalake.md) sont
maintenus par l'équipe Lakehouse. Le service métier concerné analyse les lignes
rejetées.

## Consulter la dernière mise à jour

Pour une table Delta, lire la date du dernier commit avec une session Spark
configurée pour Delta et MinIO. Exemple pour la table de ventes journalières :

```python
from delta.tables import DeltaTable

DeltaTable.forPath(
    spark, "s3a://consumption/postgres/gross-sales-daily/"
).history(1).select("version", "timestamp", "operation").show(truncate=False)
```

Pour le relevé horaire, ouvrir `consumption → overview → orders-hourly.json`
dans la console MinIO et consulter **Last modified**. Pour un relevé Parquet
publié en plusieurs objets, consulter la modification la plus récente des
fichiers du relevé. Vérifier également l'état du dernier job si une publication
a été interrompue.

L'heure de publication indique la fraîcheur de la table. La date de paiement,
l'heure de l'événement et l'heure d'actualisation de la page ont chacune leur
propre signification.
