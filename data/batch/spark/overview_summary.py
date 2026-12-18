"""Publie le relevé de l'onglet « Vue d'ensemble » dans la zone consumption.

Ce job ne recalcule rien depuis PostgreSQL : il part des agrégats déjà produits
ET VÉRIFIÉS par le batch (`gross-sales-daily` est rapproché ligne à ligne avec
la base par `verify_gross_sales.py`) et de l'état de stock `curated`. Le BFF
(`data/dashboard-api/`) ne fait ensuite que servir ce relevé : aucun chiffre du
dashboard n'est calculé au moment de l'affichage.

Sortie : un seul objet JSON, `s3a://consumption/overview/summary.json`.
Remplacer un objet unique évite d'exposer à l'API un dossier à moitié réécrit.
"""
import datetime as dt
import json

from pyspark.sql import SparkSession, functions as F

DAILY_SALES_PATH = "s3a://consumption/postgres/gross-sales-daily/"
WAREHOUSE_FILL_PATH = "s3a://consumption/postgres/warehouse-fill/"
CURATED_STOCK_PATH = "s3a://curated/postgres/stock/"
OUTPUT_PATH = "s3a://consumption/overview/summary.json"
# Nombre de produits en tension listés dans le relevé : de quoi remplir un
# encart « bientôt en rupture », pas de quoi servir un export.
TOP_RUPTURES = 10

spark = (
    SparkSession.builder.appName("market-overview-summary")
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


def ecrire_json(payload: dict) -> None:
    """Écrit UN objet S3, en remplaçant le précédent d'un coup."""
    octets = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    chemin = spark._jvm.org.apache.hadoop.fs.Path(OUTPUT_PATH)
    systeme = chemin.getFileSystem(spark.sparkContext._jsc.hadoopConfiguration())
    sortie = systeme.create(chemin, True)
    try:
        sortie.write(bytearray(octets))
    finally:
        sortie.close()


try:
    spark.sparkContext.setLogLevel("WARN")

    # --- Chiffres par jour -------------------------------------------------
    # Panier moyen = ventes / transactions, arrondi au centime. Calculé ici et
    # pas dans l'écran : deux écrans ne doivent pas pouvoir l'arrondir
    # différemment.
    jours = (
        spark.read.format("delta").load(DAILY_SALES_PATH)
        .withColumn(
            "average_basket_cents",
            F.when(
                F.col("gross_transactions") > 0,
                F.round(F.col("gross_sales_cents") / F.col("gross_transactions")).cast("long"),
            ),
        )
        .select(
            F.date_format("sales_date", "yyyy-MM-dd").alias("day"),
            F.col("gross_transactions").cast("long").alias("orders"),
            F.col("gross_sales_cents").cast("long").alias("revenue_cents"),
            F.col("gross_units_sold").cast("long").alias("units_sold"),
            "average_basket_cents",
        )
        .orderBy("day")
    )

    # --- Rupture de stock --------------------------------------------------
    # Un produit est jugé en rupture sur l'ENSEMBLE des entrepôts : il reste
    # vendable tant qu'un entrepôt peut le servir. `available` = quantity -
    # reserved (colonne générée en base) ; `safety_stock` est le seuil de
    # réapprovisionnement propre à la ligne, comme pour l'index partiel
    # `idx_stock_low` et la route `/v1/inventory/low-stock` du Stock.
    stock = spark.read.format("delta").load(CURATED_STOCK_PATH)
    par_produit = stock.groupBy("product_id").agg(
        F.sum("available").alias("available"),
        F.sum("safety_stock").alias("safety_stock"),
    )
    produits_suivis = par_produit.count()
    en_rupture = par_produit.filter(F.col("available") <= 0).count()
    en_tension = par_produit.filter(
        (F.col("available") > 0) & (F.col("available") <= F.col("safety_stock"))
    )

    prochaines_ruptures = (
        en_tension.orderBy(F.col("available").asc(), F.col("product_id").asc())
        .limit(TOP_RUPTURES)
        .select(
            F.col("product_id").cast("int").alias("product_id"),
            F.col("available").cast("int").alias("available"),
            F.col("safety_stock").cast("int").alias("safety_stock"),
        )
    )

    # --- Entrepôts ---------------------------------------------------------
    entrepots = spark.read.format("delta").load(WAREHOUSE_FILL_PATH)
    satures = entrepots.filter(F.col("status") == "SATURATION_PROCHE")

    releve = {
        # Fraîcheur du relevé : l'écran doit pouvoir dire DE QUAND datent ses
        # chiffres. Un dashboard muet sur sa fraîcheur fait croire au direct.
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "timezone": "Europe/Paris",
        "days": [ligne.asDict() for ligne in jours.collect()],
        "stock": {
            "products_tracked": produits_suivis,
            "out_of_stock": en_rupture,
            "near_stockout": en_tension.count(),
            "stockout_rate_pct": round(100.0 * en_rupture / produits_suivis, 2) if produits_suivis else None,
            "next_stockouts": [ligne.asDict() for ligne in prochaines_ruptures.collect()],
        },
        "warehouses": {
            "total": entrepots.count(),
            "saturated": satures.count(),
            "saturated_codes": sorted(ligne["code"] for ligne in satures.select("code").collect()),
        },
    }

    ecrire_json(releve)
    jours.orderBy(F.col("day").desc()).show(5, truncate=False)
    print(
        f"Relevé publié dans {OUTPUT_PATH} | {len(releve['days'])} jour(s) | "
        f"{en_rupture}/{produits_suivis} produit(s) en rupture | "
        f"{releve['warehouses']['saturated']} entrepôt(s) en saturation",
        flush=True,
    )
finally:
    spark.stop()
