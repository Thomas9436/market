import os
from pathlib import Path

from pyspark.sql import SparkSession, functions as F


spark = (
    SparkSession.builder.appName("market-verify-gross-sales")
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
    .config(
        "spark.sql.catalog.spark_catalog",
        "org.apache.spark.sql.delta.catalog.DeltaCatalog",
    )
    .getOrCreate()
)

try:
    spark.sparkContext.setLogLevel("WARN")

    # PostgreSQL calcule les chiffres attendus depuis les tables source en une requête.
    sql = Path(__file__).with_name("gross_sales_postgres.sql").read_text(encoding="utf-8")
    expected = (
        spark.read.format("jdbc")
        .option("url", f"jdbc:postgresql://postgres:5432/{os.environ.get('POSTGRES_DB', 'market')}")
        .option("driver", "org.postgresql.Driver")
        .option("user", "svc_batch")
        .option("password", os.environ["PG_SVC_BATCH_PASSWORD"])
        .option("query", sql)
        .load()
    )
    actual = spark.read.format("delta").load("s3a://consumption/postgres/gross-sales-daily/")
    metrics = ("gross_transactions", "gross_sales_cents", "gross_units_sold")
    expected_counts = expected.select("sales_date", *metrics)
    actual_counts = actual.select("sales_date", *metrics)

    # Comparaison dans les deux sens : lignes quotidiennes en doublon comme manquantes.
    differences = expected_counts.exceptAll(actual_counts).withColumn("source", F.lit("PostgreSQL")).unionByName(
        actual_counts.exceptAll(expected_counts).withColumn("source", F.lit("MinIO"))
    )
    if differences.take(1):
        differences.orderBy("sales_date", "source").show(20, truncate=False)
        raise RuntimeError("Écart PostgreSQL / MinIO dans les ventes brutes.")

    expected_counts.agg(
        F.count("*").alias("jours"),
        *(F.sum(name).alias(name) for name in metrics),
    ).show(truncate=False)
    print("PASS : ventes brutes PostgreSQL et MinIO identiques pour chaque jour.", flush=True)
finally:
    spark.stop()
