import os
import sys
from datetime import timedelta

from delta.tables import DeltaTable
from pyspark.sql import SparkSession, functions as F


TABLES = {
    "warehouses": ("inventory.warehouses", ["warehouse_id"], None),
    "stock": ("inventory.stock", ["product_id", "warehouse_id"], "updated_at"),
    "orders": ("orders.orders", ["order_id", "created_at"], "updated_at"),
    "order_items": (
        "orders.order_items",
        ["order_id", "line_no", "order_created_at"],
        "updated_at",
    ),
    "customers": ("orders.customers", ["customer_id"], "updated_at"),
    "payments": (
        "payments.payments",
        ["payment_id"],
        "GREATEST(created_at, processed_at, refunded_at)",
    ),
}

selection = sys.argv[1]
table_names = list(TABLES) if selection == "all" else [selection]

spark = (
    SparkSession.builder.appName("market-postgres-to-raw")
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


def ingest_table(name):
    source, keys, change_time = TABLES[name]
    destination = f"s3a://raw/postgres/{name}/"
    timestamp_sql = change_time or "CAST(NULL AS TIMESTAMPTZ)"

    incoming = (
        spark.read.format("jdbc")
        .option("url", f"jdbc:postgresql://postgres:5432/{os.environ.get('POSTGRES_DB', 'market')}")
        .option("driver", "org.postgresql.Driver")
        .option("user", "svc_batch")
        .option("password", os.environ["PG_SVC_BATCH_PASSWORD"])
        .option("dbtable", f"(SELECT *, {timestamp_sql} AS source_changed_at FROM {source}) src")
        .load()
    )
    if name == "order_items":
        # L'horodatage est déjà présent sous source_changed_at dans le schéma Delta.
        incoming = incoming.drop("updated_at")

    exists = DeltaTable.isDeltaTable(spark, destination)

    if exists and change_time:
        last_time = (
            spark.read.format("delta").load(destination)
            .agg(F.max("source_changed_at"))
            .first()[0]
        )
        if last_time is not None:
            incoming = incoming.filter(
                F.col("source_changed_at") >= F.lit(last_time - timedelta(days=1))
            )

    if not exists:
        incoming.write.format("delta").mode("errorifexists").save(destination)
    else:
        key_match = " AND ".join(f"old.{key} = new.{key}" for key in keys)
        row_changed = " OR ".join(
            f"NOT (old.{col} <=> new.{col})"
            for col in incoming.columns
            if col not in keys
        )
        (
            DeltaTable.forPath(spark, destination).alias("old")
            .merge(incoming.alias("new"), key_match)
            .whenMatchedUpdateAll(condition=row_changed)
            .whenNotMatchedInsertAll()
            .execute()
        )

    saved = spark.read.format("delta").load(destination)

    if name == "stock":
        saved.filter("product_id = 1 AND warehouse_id = 2").select(
            "product_id", "warehouse_id", "quantity", "version"
        ).show(truncate=False)

    print(f"{source} → {destination} | {saved.count()} lignes", flush=True)


try:
    spark.sparkContext.setLogLevel("WARN")
    for name in table_names:
        ingest_table(name)
finally:
    spark.stop()
