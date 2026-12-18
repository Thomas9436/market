from pyspark.sql import SparkSession, functions as F


CURATED = "s3a://curated/postgres"
CONSUMPTION = "s3a://consumption/postgres"
BUSINESS_TIME_ZONE = "Europe/Paris"

spark = (
    SparkSession.builder.appName("market-gross-sales")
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


def publish(data, name):
    path = f"{CONSUMPTION}/{name}/"
    data.write.format("delta").mode("overwrite").save(path)
    saved = spark.read.format("delta").load(path)
    print(f"{path} | {saved.count()} lignes", flush=True)
    return saved


def gross_metrics(lines, *dimensions):
    return lines.groupBy(*dimensions).agg(
        F.countDistinct("order_id").alias("gross_transactions"),
        F.sum("line_total_cents").alias("gross_sales_cents"),
        F.sum("quantity").alias("gross_units_sold"),
    )


try:
    spark.sparkContext.setLogLevel("WARN")

    payments = (
        spark.read.format("delta").load(f"{CURATED}/payments/")
        .filter(F.col("status").isin("AUTHORIZED", "REFUNDED"))
        .groupBy("order_id")
        .agg(
            F.count("*").alias("candidate_payments"),
            F.max("processed_at").alias("processed_at"),
            F.sum("amount_cents").alias("payment_amount_cents"),
        )
    )
    orders = (
        spark.read.format("delta").load(f"{CURATED}/orders/")
        .groupBy("order_id")
        .agg(F.count("*").alias("order_matches"), F.max("created_at").alias("order_created_at"))
    )
    items = spark.read.format("delta").load(f"{CURATED}/order_items/").select(
        "order_id", "order_created_at", "line_no", "product_id", "warehouse_id",
        "quantity", "line_total_cents",
    )
    item_totals = items.groupBy("order_id", "order_created_at").agg(
        F.sum("line_total_cents").alias("items_amount_cents")
    )

    reconciled = (
        payments.join(orders, "order_id", "left")
        .join(item_totals, ["order_id", "order_created_at"], "left")
        .withColumn("sales_date", F.to_date(F.from_utc_timestamp("processed_at", BUSINESS_TIME_ZONE)))
        .withColumn("difference_cents", F.col("payment_amount_cents") - F.col("items_amount_cents"))
        .withColumn(
            "issue",
            F.when(F.col("candidate_payments") > 1, "MULTIPLE_SUCCESSFUL_PAYMENTS")
            .when(F.col("processed_at").isNull(), "MISSING_PROCESSED_AT")
            .when(F.col("order_matches").isNull(), "UNKNOWN_ORDER")
            .when(F.col("order_matches") > 1, "AMBIGUOUS_ORDER_ID")
            .when(F.col("items_amount_cents").isNull(), "NO_ORDER_ITEMS")
            .when(F.col("difference_cents") != 0, "AMOUNT_MISMATCH"),
        )
    )

    exceptions = publish(reconciled.filter(F.col("issue").isNotNull()), "gross-sales-reconciliation")
    exceptions.groupBy("issue").count().show(truncate=False)

    # Les écarts de montant restent visibles. Le chiffre de vente suit les lignes.
    eligible = reconciled.filter(F.col("issue").isNull() | (F.col("issue") == "AMOUNT_MISMATCH"))
    lines = publish(
        eligible.select("order_id", "order_created_at", "sales_date")
        .join(items, ["order_id", "order_created_at"])
        .withColumn("warehouse_unassigned", F.col("warehouse_id").isNull()),
        "gross-sales-lines",
    )
    daily = publish(gross_metrics(lines, "sales_date"), "gross-sales-daily")
    by_dimension = publish(
        gross_metrics(lines, "sales_date", "product_id", "warehouse_id", "warehouse_unassigned"),
        "gross-sales-by-product-warehouse",
    )

    daily_totals = daily.agg(
        F.sum("gross_sales_cents"), F.sum("gross_units_sold"), F.sum("gross_transactions")
    ).first()
    dimension_totals = by_dimension.agg(F.sum("gross_sales_cents"), F.sum("gross_units_sold")).first()
    if tuple(daily_totals[:2]) != tuple(dimension_totals):
        raise RuntimeError("Les ventes et quantités diffèrent entre les deux agrégats.")
    if (daily_totals[2] or 0) != eligible.count():
        raise RuntimeError("Le nombre de transactions diffère du nombre de commandes éligibles.")

    print(
        f"Gross vérifié | centimes : {daily_totals[0]} | unités : {daily_totals[1]}"
        f" | transactions : {daily_totals[2]}",
        flush=True,
    )
finally:
    spark.stop()
