from pyspark.sql import SparkSession, functions as F


spark = (
    SparkSession.builder.appName("market-stock-raw-to-staging")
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

try:
    spark.sparkContext.setLogLevel("WARN")

    for table_name in ("stock", "warehouses"):
        source = f"s3a://raw/postgres/{table_name}/"
        destination = f"s3a://staging/postgres/{table_name}/"

        data = spark.read.format("delta").load(source)
        print(f"\nTable : {table_name}", flush=True)
        data.printSchema()
        print(f"Lignes dans raw : {data.count()}", flush=True)

        clean_data = data.dropDuplicates()
        clean_data.write.format("delta").mode("overwrite").save(destination)

        saved_data = spark.read.format("delta").load(destination)
        print(f"Lignes dans staging : {saved_data.count()}", flush=True)
        print(f"Résultat écrit dans {destination}", flush=True)

    stock = spark.read.format("delta").load("s3a://staging/postgres/stock/")

    warehouses = spark.read.format("delta").load("s3a://staging/postgres/warehouses/")

    duplicate_keys = (
        stock.groupBy("product_id", "warehouse_id")
        .count()
        .filter(F.col("count") > 1)
    )

    invalid_stock = stock.filter(
        F.col("quantity").isNull()
        | F.col("reserved").isNull()
        | (F.col("quantity") < 0)
        | (F.col("reserved") < 0)
        | (F.col("reserved") > F.col("quantity"))
    )

    invalid_capacity = warehouses.filter(
        F.col("capacity_units").isNull() | (F.col("capacity_units") <= 0)
    )

    print(f"Clés de stock en double : {duplicate_keys.count()}", flush=True)
    print(f"Lignes de stock invalides : {invalid_stock.count()}", flush=True)
    print(f"Entrepôts avec capacité invalide : {invalid_capacity.count()}", flush=True)

    stock_errors = invalid_stock.withColumn(
        "error_reason",
        F.when(
            F.col("reserved") > F.col("quantity"),
            F.lit("RESERVED_EXCEEDS_QUANTITY"),
        ).otherwise(F.lit("INVALID_STOCK_QUANTITY")),
    )

    warehouse_errors = invalid_capacity.withColumn(
        "error_reason", F.lit("INVALID_CAPACITY")
    )

    duplicate_errors = stock.join(
        duplicate_keys.select("product_id", "warehouse_id"),
        ["product_id", "warehouse_id"],
        "inner",
    ).withColumn("error_reason", F.lit("DUPLICATE_STOCK_KEY"))

    for name, errors in (
        ("stock_invalid", stock_errors),
        ("warehouses_invalid", warehouse_errors),
        ("stock_duplicate_keys", duplicate_errors),
    ):
        path = f"s3a://curated/quarantine/postgres/{name}/"
        errors.write.format("delta").mode("overwrite").save(path)
        print(f"Quarantaine {name} : {errors.count()} lignes", flush=True)

    if (
        duplicate_keys.count() > 0
        or invalid_stock.count() > 0
        or invalid_capacity.count() > 0
    ):
        raise RuntimeError("Contrôles qualité en échec : publication curated arrêtée.")

    for table_name, data in (("stock", stock), ("warehouses", warehouses)):
        destination = f"s3a://curated/postgres/{table_name}/"
        data.write.format("delta").mode("overwrite").save(destination)

        saved = spark.read.format("delta").load(destination)
        print(f"{destination} : {saved.count()} lignes", flush=True)

    curated_stock = spark.read.format("delta").load("s3a://curated/postgres/stock/")
    curated_warehouses = spark.read.format("delta").load(
        "s3a://curated/postgres/warehouses/"
    )

    stock_by_warehouse = curated_stock.groupBy("warehouse_id").agg(
        F.sum("quantity").alias("units_in_stock")
    )

    warehouse_fill = (
        curated_warehouses.filter(F.col("is_active"))
        .join(stock_by_warehouse, "warehouse_id", "left")
        .fillna({"units_in_stock": 0})
        .withColumn(
            "fill_rate_pct",
            100.0 * F.col("units_in_stock") / F.col("capacity_units"),
        )
        .withColumn(
            "status",
            F.when(
                F.col("fill_rate_pct") > F.col("alert_threshold_pct"),
                F.lit("SATURATION_PROCHE"),
            ).otherwise(F.lit("NORMAL")),
        )
        .withColumn("fill_rate_pct", F.round("fill_rate_pct", 1))
        .select(
            "warehouse_id", "code", "units_in_stock", "capacity_units",
            "alert_threshold_pct", "fill_rate_pct", "status",
        )
    )

    output = "s3a://consumption/postgres/warehouse-fill/"
    warehouse_fill.write.format("delta").mode("overwrite").save(output)

    saved_fill = spark.read.format("delta").load(output)
    print(f"{output} : {saved_fill.count()} entrepôts", flush=True)
    saved_fill.orderBy("warehouse_id").show(truncate=False)

finally:
    spark.stop()
