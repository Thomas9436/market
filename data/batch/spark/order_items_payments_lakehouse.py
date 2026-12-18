from pyspark.sql import SparkSession, functions as F
from pyspark.sql.window import Window


CURATED_ORDERS = "s3a://curated/postgres/orders/"

spark = (
    SparkSession.builder.appName("market-order-items-payments-lakehouse")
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


def check_order_items(items):
    keys = ["order_id", "order_created_at", "line_no"]
    order_keys = (
        spark.read.format("delta").load(CURATED_ORDERS)
        .select("order_id", F.col("created_at").alias("order_created_at"))
        .withColumn("order_exists", F.lit(True))
    )
    return (
        items.withColumn("rows_per_key", F.count("*").over(Window.partitionBy(*keys)))
        .join(order_keys, ["order_id", "order_created_at"], "left")
        .withColumn(
            "error_reason",
            F.when(
                F.col("order_id").isNull() | F.col("order_created_at").isNull()
                | F.col("line_no").isNull() | (F.col("line_no") <= 0),
                "INVALID_ITEM_KEY",
            )
            .when(F.col("rows_per_key") > 1, "DUPLICATE_ITEM_KEY")
            .when(F.col("order_exists").isNull(), "UNKNOWN_ORDER")
            .when(
                F.col("product_id").isNull() | (F.col("product_id") <= 0)
                | F.col("product_name_snapshot").isNull(),
                "INVALID_PRODUCT",
            )
            .when(
                F.col("quantity").isNull() | ~F.col("quantity").between(1, 99),
                "INVALID_QUANTITY",
            )
            .when(
                F.col("unit_price_cents").isNull() | (F.col("unit_price_cents") <= 0),
                "INVALID_UNIT_PRICE",
            )
            .when(
                F.col("line_total_cents").isNull()
                | (F.col("line_total_cents") != F.col("quantity") * F.col("unit_price_cents")),
                "INVALID_LINE_TOTAL",
            ),
        )
    )


def check_payments(payments):
    order_ids = (
        spark.read.format("delta").load(CURATED_ORDERS)
        .select("order_id").distinct()
        .withColumn("order_exists", F.lit(True))
    )
    return (
        payments.withColumn(
            "rows_per_payment", F.count("*").over(Window.partitionBy("payment_id"))
        )
        .withColumn(
            "rows_per_request", F.count("*").over(Window.partitionBy("idempotency_key"))
        )
        .join(order_ids, "order_id", "left")
        .withColumn(
            "error_reason",
            F.when(
                F.col("payment_id").isNull() | F.col("idempotency_key").isNull(),
                "MISSING_PAYMENT_KEY",
            )
            .when(F.col("rows_per_payment") > 1, "DUPLICATE_PAYMENT")
            .when(F.col("rows_per_request") > 1, "DUPLICATE_IDEMPOTENCY_KEY")
            .when(F.col("order_exists").isNull(), "UNKNOWN_ORDER")
            .when(F.col("amount_cents").isNull() | (F.col("amount_cents") <= 0), "INVALID_AMOUNT")
            .when(F.col("currency").isNull() | (F.col("currency") != "EUR"), "INVALID_CURRENCY")
            .when(
                F.col("method").isNull()
                | ~F.col("method").isin("CARD", "PAYPAL", "APPLE_PAY", "GIFT_CARD"),
                "INVALID_METHOD",
            )
            .when(
                F.col("status").isNull() | ~F.col("status").isin("PENDING", "AUTHORIZED", "REFUSED", "REFUNDED"),
                "INVALID_STATUS",
            )
            .when((F.col("status") == "REFUSED") != F.col("failure_reason").isNotNull(), "INVALID_FAILURE_REASON")
            .when((F.col("status") == "REFUNDED") != F.col("refunded_at").isNotNull(), "INVALID_REFUND_DATE")
            .when(
                F.col("card_last4").isNotNull() & ~F.col("card_last4").rlike(r"^[0-9]{4}$"),
                "INVALID_CARD_LAST4",
            )
            .when(
                F.col("risk_score").isNotNull() & ~F.col("risk_score").between(0, 1),
                "INVALID_RISK_SCORE",
            )
            .when(F.col("created_at").isNull(), "MISSING_CREATED_AT"),
        )
    )


def publish(table, check, identifiers):
    source = f"s3a://raw/postgres/{table}/"
    staging = f"s3a://staging/postgres/{table}/"
    curated = f"s3a://curated/postgres/{table}/"
    quarantine = f"s3a://curated/quarantine/postgres/{table}_invalid/"

    raw = spark.read.format("delta").load(source)
    raw_count = raw.count()
    raw.dropDuplicates().write.format("delta").mode("overwrite").save(staging)
    staged = spark.read.format("delta").load(staging)
    staged_count = staged.count()
    print(f"{table} | raw : {raw_count} | staging : {staged_count}", flush=True)

    checked = check(staged)
    rejected = checked.filter(F.col("error_reason").isNotNull()).select(*identifiers, "error_reason")
    rejected.write.format("delta").mode("overwrite").save(quarantine)
    saved_rejections = spark.read.format("delta").load(quarantine)
    rejected_count = saved_rejections.count()
    print(f"{table} | quarantaine : {rejected_count}", flush=True)
    if rejected_count:
        saved_rejections.groupBy("error_reason").count().show(truncate=False)
        raise RuntimeError(f"{table} : publication curated arrêtée.")

    checked.select(*staged.columns).write.format("delta").mode("overwrite").save(curated)
    saved_count = spark.read.format("delta").load(curated).count()
    if saved_count != staged_count:
        raise RuntimeError(f"{table} : nombre de lignes incohérent après relecture.")
    print(f"{table} | curated : {saved_count} | {curated}", flush=True)


try:
    spark.sparkContext.setLogLevel("WARN")
    publish("order_items", check_order_items, ("order_id", "order_created_at", "line_no"))
    publish("payments", check_payments, ("payment_id", "order_id"))
finally:
    spark.stop()
