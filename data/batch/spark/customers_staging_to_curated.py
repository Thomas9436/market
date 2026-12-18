from pyspark.sql import SparkSession, functions as F
from pyspark.sql.window import Window


SOURCE = "s3a://staging/postgres/customers/"
DESTINATION = "s3a://curated/postgres/customers/"
QUARANTINE = "s3a://curated/quarantine/postgres/customers_invalid/"


spark = (
    SparkSession.builder.appName("market-customers-staging-to-curated")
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

    customers = spark.read.format("delta").load(SOURCE)

    if "email" in customers.columns:
        raise RuntimeError("La colonne email est présente dans staging.")

    # Compter les lignes qui ont le même identifiant client.
    same_customer = Window.partitionBy("customer_id")
    checked = customers.withColumn(
        "rows_per_customer", F.count("*").over(same_customer)
    ).withColumn(
        "error_reason",
        F.when(F.col("customer_id").isNull(), "MISSING_CUSTOMER_ID")
        .when(F.col("rows_per_customer") > 1, "DUPLICATE_CUSTOMER_ID")
        .when(
            F.col("email_code").isNull()
            | ~F.col("email_code").rlike(r"^[0-9a-f]{64}$"),
            "INVALID_EMAIL_CODE",
        )
        .when(
            F.col("segment").isNull()
            | ~F.col("segment").isin("STANDARD", "PREMIUM", "VIP"),
            "INVALID_SEGMENT",
        ),
    )

    rejected = checked.filter(F.col("error_reason").isNotNull()).select(
        "customer_id", "error_reason"
    )
    rejected_count = rejected.count()

    # Écrire les rejets avant de décider si la publication peut continuer.
    rejected.write.format("delta").mode("overwrite").save(QUARANTINE)
    print(f"Clients en quarantaine : {rejected_count}", flush=True)

    if rejected_count:
        rejected.groupBy("error_reason").count().show(truncate=False)
        raise RuntimeError("Contrôles en échec : publication curated arrêtée.")

    clean = checked.drop("rows_per_customer", "error_reason")
    expected_count = customers.count()
    clean.write.format("delta").mode("overwrite").save(DESTINATION)

    saved = spark.read.format("delta").load(DESTINATION)
    saved_count = saved.count()
    if saved_count != expected_count or "email" in saved.columns:
        raise RuntimeError("Vérification de la table curated en échec.")

    print(f"Lignes dans staging : {expected_count}", flush=True)
    print(f"Lignes dans curated : {saved_count}", flush=True)
    print(f"Résultat vérifié dans {DESTINATION}", flush=True)

finally:
    spark.stop()