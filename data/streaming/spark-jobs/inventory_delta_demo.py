import sys

from pyspark.sql import SparkSession, functions as F

run_name = sys.argv[1]
source_path = "s3a://staging/inventory-fill-rates/"
delta_path = f"s3a://curated/inventory-delta-demo/{run_name}/"

spark = (
    SparkSession.builder.appName("market-inventory-delta-demo")
    .config("spark.ui.enabled", "false")
    .config("spark.hadoop.fs.s3a.endpoint", "http://minio:9000")
    .config("spark.hadoop.fs.s3a.path.style.access", "true")
    .config("spark.hadoop.fs.s3a.connection.ssl.enabled", "false")
    .config(
        "spark.hadoop.fs.s3a.aws.credentials.provider",
        "com.amazonaws.auth.EnvironmentVariableCredentialsProvider",
    )
    .config(
        "spark.sql.extensions",
        "io.delta.sql.DeltaSparkSessionExtension",
    )
    .config(
        "spark.sql.catalog.spark_catalog",
        "org.apache.spark.sql.delta.catalog.DeltaCatalog",
    )
    .getOrCreate()
)

try:
    spark.sparkContext.setLogLevel("WARN")

    history = spark.read.parquet(source_path)
    warehouse = history.filter(F.col("warehouse_id") == "WH-01")

    before = warehouse.filter(F.col("event_id") == "test-004")
    after = warehouse.filter(F.col("event_id") == "test-005")

    if before.count() != 1 or after.count() != 1:
        raise ValueError("Il faut exactement une ligne test-004 et une ligne test-005.")

    print("Création de la version 0", flush=True)
    before.write.format("delta").mode("errorifexists").save(delta_path)

    print("Mise à jour vers la version 1", flush=True)
    after.write.format("delta").mode("overwrite").save(delta_path)

    columns = [
        "event_id", "warehouse_id", "fill_rate_pct",
        "is_over_capacity_threshold",
    ]

    print("Version actuelle", flush=True)
    spark.read.format("delta").load(delta_path).select(*columns).show()

    print("Ancienne version : 0", flush=True)
    (
        spark.read.format("delta")
        .option("versionAsOf", 0)
        .load(delta_path)
        .select(*columns)
        .show()
    )

    print("Historique Delta", flush=True)
    spark.sql(f"DESCRIBE HISTORY delta.`{delta_path}`").select(
        "version", "operation", "timestamp"
    ).show()
finally:
    spark.stop()