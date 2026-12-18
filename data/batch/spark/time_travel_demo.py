"""Time-travel Delta sur une table réelle du Lakehouse (volet 2, ADR-004).

Le sujet demande de **démontrer** le time-travel, pas d'affirmer qu'il existe.
Ce job ne fabrique aucune donnée : il lit `curated/postgres/stock/`, la table
publiée par `stock_lakehouse.py` à chaque passage du batch, et montre la même
ligne de stock telle qu'elle était à la version précédente et telle qu'elle est
aujourd'hui.

Appelé deux fois par `python market.py time-travel`, de part et d'autre d'un
vrai mouvement de stock passé par l'API :

    1er appel  -> photo de référence (version N)
    mouvement  -> PUT /v1/inventory/{productId} via la gateway
    batch      -> postgres_to_raw.py stock + stock_lakehouse.py (version N+1)
    2e appel   -> la version N+1 montre la nouvelle quantité, la version N
                  montre encore l'ancienne, et `timestampAsOf` la retrouve
                  par la date plutôt que par le numéro.

Arguments : <product_id> <warehouse_id>
"""
import sys

from delta.tables import DeltaTable
from pyspark.sql import SparkSession, functions as F

CHEMIN = "s3a://curated/postgres/stock/"
COLONNES = ["product_id", "warehouse_id", "quantity", "reserved", "available", "version"]

product_id = int(sys.argv[1])
warehouse_id = int(sys.argv[2])

spark = (
    SparkSession.builder.appName("market-time-travel-demo")
    .config("spark.ui.enabled", "false")
    .config("spark.sql.session.timeZone", "UTC")
    .config("spark.hadoop.fs.s3a.endpoint", "http://minio:9000")
    .config("spark.hadoop.fs.s3a.path.style.access", "true")
    .config("spark.hadoop.fs.s3a.connection.ssl.enabled", "false")
    .config(
        "spark.hadoop.fs.s3a.aws.credentials.provider",
        "com.amazonaws.auth.EnvironmentVariableCredentialsProvider",
    )
    .config("spark.sql.extensions", "io.delta.sql.DeltaSparkSessionExtension")
    .config("spark.sql.catalog.spark_catalog", "org.apache.spark.sql.delta.catalog.DeltaCatalog")
    .getOrCreate()
)


def ligne(lecteur):
    """La ligne (produit, entrepôt) d'une lecture Delta, ou None si absente."""
    trouve = (
        lecteur.filter(
            (F.col("product_id") == product_id) & (F.col("warehouse_id") == warehouse_id)
        )
        .select(*COLONNES)
        .collect()
    )
    return trouve[0] if trouve else None


def afficher(titre, row):
    if row is None:
        print(f"{titre:<34} : ligne absente", flush=True)
    else:
        print(
            f"{titre:<34} : quantity={row['quantity']}  reserved={row['reserved']}  "
            f"available={row['available']}  version SQL={row['version']}",
            flush=True,
        )


try:
    spark.sparkContext.setLogLevel("WARN")

    table = DeltaTable.forPath(spark, CHEMIN)
    historique = table.history().select("version", "timestamp", "operation").orderBy(
        F.col("version").desc()
    )
    commits = historique.collect()
    derniere = commits[0]["version"]

    print(f"Table Delta : {CHEMIN}", flush=True)
    print(f"Ligne observée : product_id={product_id}, warehouse_id={warehouse_id}", flush=True)
    print(f"Versions existantes : {len(commits)} (la plus récente est la {derniere})", flush=True)
    print("", flush=True)
    print("Historique Delta (DESCRIBE HISTORY) :", flush=True)
    historique.show(10, truncate=False)

    courante = ligne(spark.read.format("delta").load(CHEMIN))
    afficher(f"Version courante ({derniere})", courante)

    if derniere == 0:
        print("", flush=True)
        print(
            "Une seule version pour l'instant : relancer après un mouvement de stock "
            "pour voir le time-travel.",
            flush=True,
        )
    else:
        precedente = ligne(
            spark.read.format("delta").option("versionAsOf", derniere - 1).load(CHEMIN)
        )
        afficher(f"Version précédente ({derniere - 1})", precedente)

        # Même lecture, mais par la DATE : c'est la forme utile en exploitation
        # (« l'état du stock avant l'incident de 14 h »), celle qui ne suppose
        # pas de connaître le numéro de commit.
        #
        # On vise le MILIEU de l'intervalle entre les deux versions. Delta
        # refuse un horodatage antérieur au premier commit à la milliseconde
        # près : viser le commit lui-même, tronqué à la seconde, tombe juste
        # avant et échoue.
        entre_les_deux = commits[1]["timestamp"] + (
            commits[0]["timestamp"] - commits[1]["timestamp"]
        ) / 2
        par_date = ligne(
            spark.read.format("delta")
            .option("timestampAsOf", entre_les_deux.strftime("%Y-%m-%d %H:%M:%S"))
            .load(CHEMIN)
        )
        afficher(f"Lu à la date {entre_les_deux:%Y-%m-%d %H:%M:%S}", par_date)

        if courante and precedente and courante["quantity"] != precedente["quantity"]:
            ecart = courante["quantity"] - precedente["quantity"]
            print("", flush=True)
            print(
                f"=> Le mouvement de stock est visible dans l'historique Delta : "
                f"{precedente['quantity']} -> {courante['quantity']} ({ecart:+d} unités), "
                f"et l'ancienne valeur reste lisible sans sauvegarde séparée.",
                flush=True,
            )
        else:
            print("", flush=True)
            print(
                "=> Les deux versions portent la même quantité : le batch a republié "
                "la table sans qu'un mouvement l'ait modifiée.",
                flush=True,
            )

        # Total de la table aux deux versions : le time-travel ne sert pas qu'à
        # une ligne, il permet de rejouer un indicateur entier tel qu'il était.
        total_courant = spark.read.format("delta").load(CHEMIN).agg(
            F.sum("quantity")
        ).collect()[0][0]
        total_precedent = (
            spark.read.format("delta")
            .option("versionAsOf", derniere - 1)
            .load(CHEMIN)
            .agg(F.sum("quantity"))
            .collect()[0][0]
        )
        print(
            f"Unités en stock, toutes lignes : version {derniere - 1} = {total_precedent}, "
            f"version {derniere} = {total_courant}",
            flush=True,
        )
finally:
    spark.stop()
