from pyspark.sql import SparkSession, functions as F
from pyspark.sql.window import Window


RAW = "s3a://raw/postgres/orders/"
STAGING = "s3a://staging/postgres/orders/"
CURATED = "s3a://curated/postgres/orders/"
CUSTOMERS = "s3a://curated/postgres/customers/"
QUARANTINE = "s3a://curated/quarantine/postgres/orders_invalid/"
STATUSES = (
    "PENDING", "STOCK_RESERVED", "PAID", "PAYMENT_FAILED",
    "IN_PREPARATION", "SHIPPED", "DELIVERED", "CANCELLED",
)

spark = (
    SparkSession.builder.appName("market-orders-lakehouse")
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

    raw = spark.read.format("delta").load(RAW)
    print(f"Lignes dans raw : {raw.count()}", flush=True)
    raw.dropDuplicates().write.format("delta").mode("overwrite").save(STAGING)

    orders = spark.read.format("delta").load(STAGING)
    staged_count = orders.count()
    print(f"Lignes dans staging : {staged_count}", flush=True)
    customers = (
        spark.read.format("delta").load(CUSTOMERS)
        .select("customer_id").distinct()
        .withColumn("customer_exists", F.lit(True))
    )

    key = Window.partitionBy("order_id", "created_at")
    checked = (
        orders.withColumn("rows_per_key", F.count("*").over(key))
        .join(customers, "customer_id", "left")
        .withColumn(
            "error_reason",
            F.when(
                F.col("order_id").isNull() | F.col("created_at").isNull(),
                "MISSING_ORDER_KEY",
            )
            .when(F.col("rows_per_key") > 1, "DUPLICATE_ORDER_KEY")
            .when(F.col("customer_exists").isNull(), "UNKNOWN_CUSTOMER")
            .when(F.col("status").isNull() | ~F.col("status").isin(*STATUSES), "INVALID_STATUS")
            .when(
                F.col("channel").isNull()
                | ~F.col("channel").isin("WEB", "MOBILE_APP", "MARKETPLACE"),
                "INVALID_CHANNEL",
            )
            .when(
                F.col("item_count").isNull() | ~F.col("item_count").between(1, 50),
                "INVALID_ITEM_COUNT",
            )
            .when(F.col("total_cents").isNull() | (F.col("total_cents") < 0), "INVALID_TOTAL")
            .when(F.col("currency").isNull() | (F.col("currency") != "EUR"), "INVALID_CURRENCY")
            .when(
                F.col("status").isin("PAYMENT_FAILED", "CANCELLED")
                != F.col("failure_reason").isNotNull(),
                "INVALID_FAILURE_REASON",
            )
            .when(F.col("updated_at").isNull(), "MISSING_UPDATED_AT"),
        )
    )
    rejected = checked.filter(F.col("error_reason").isNotNull()).select(
        "order_id", "created_at", "customer_id", "error_reason"
    )
    rejected_count = rejected.count()
    rejected.write.format("delta").mode("overwrite").save(QUARANTINE)
    print(f"Commandes en quarantaine : {rejected_count}", flush=True)
    if rejected_count:
        rejected.groupBy("error_reason").count().show(truncate=False)
        raise RuntimeError("Contrôles en échec : publication curated arrêtée.")

    clean = checked.select(*orders.columns)
    clean.write.format("delta").mode("overwrite").save(CURATED)
    saved_count = spark.read.format("delta").load(CURATED).count()
    if saved_count != staged_count:
        raise RuntimeError("Nombre de commandes incohérent après relecture de curated.")

    print(f"Lignes dans curated : {saved_count}", flush=True)
    print(f"Résultat vérifié dans {CURATED}", flush=True)
finally:
    spark.stop()
