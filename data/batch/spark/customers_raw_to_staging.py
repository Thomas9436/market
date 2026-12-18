import os

from pyspark.sql import SparkSession, functions as F


SOURCE = "s3a://raw/postgres/customers/"
DESTINATION = "s3a://staging/postgres/customers/"
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"

salt = os.environ.get("CUSTOMER_EMAIL_SALT")
if not salt:
    raise RuntimeError("CUSTOMER_EMAIL_SALT est obligatoire.")

spark = (
    SparkSession.builder.appName("market-customers-raw-to-staging")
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

    # 1. Lire les clients et supprimer les doublons strictement identiques.
    raw = spark.read.format("delta").load(SOURCE)
    raw_count = raw.count()
    customers = raw.dropDuplicates()
    customer_count = customers.count()

    # 2. Vérifier les identifiants et les adresses e-mail.
    email = F.lower(F.trim(F.col("email").cast("string")))

    invalid_customers = customers.filter(
        F.col("customer_id").isNull()
        | email.isNull()
        | ~email.rlike(EMAIL_PATTERN)
    )
    duplicate_ids = (
        customers.groupBy("customer_id")
        .count()
        .filter(F.col("count") > 1)
    )

    invalid_count = invalid_customers.count()
    duplicate_count = duplicate_ids.count()
    print(f"Lignes dans raw : {raw_count}", flush=True)
    print(f"Doublons identiques supprimés : {raw_count - customer_count}", flush=True)
    print(f"Lignes invalides : {invalid_count}", flush=True)
    print(f"Identifiants clients en double : {duplicate_count}", flush=True)

    if invalid_count or duplicate_count:
        raise RuntimeError("Contrôles en échec : écriture staging arrêtée.")

    # 3. Remplacer l'e-mail par un code SHA-256 avant d'écrire dans staging.
    staged = customers.withColumn(
        "email_code",
        F.sha2(F.concat(F.lit(salt), F.lit(":"), email), 256),
    ).drop("email")

    staged.write.format("delta").mode("overwrite").save(DESTINATION)

    # 4. Relire la table et vérifier le résultat.
    saved = spark.read.format("delta").load(DESTINATION)
    saved_count = saved.count()
    invalid_codes = saved.filter(
        F.col("email_code").isNull()
        | ~F.col("email_code").rlike(r"^[0-9a-f]{64}$")
    ).count()

    if saved_count != customer_count or "email" in saved.columns or invalid_codes:
        raise RuntimeError("Vérification de la table staging en échec.")

    print(f"Lignes dans staging : {saved_count}", flush=True)
    print(f"Résultat vérifié dans {DESTINATION}", flush=True)

finally:
    spark.stop()