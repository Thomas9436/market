from pyspark.sql import SparkSession, functions as F
from pyspark.sql.window import Window

from inventory_quality import inventory_reject_reason

spark = (
    SparkSession.builder.appName("market-inventory-quality-demo")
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

    incoming = spark.read.csv(
        "s3a://staging/inventory-quality-demo.csv",
        header=True,
        enforceSchema=False,
        schema="event_id STRING, warehouse_id STRING, stock INT, capacity INT",
    )

    same_event = Window.partitionBy("event_id")
    checked = incoming.withColumn(
        "event_count",
        F.count("*").over(same_event),
    ).withColumn(
        "reject_reason",
        F.coalesce(
            inventory_reject_reason(),
            F.when(F.col("event_count") > 1, "DUPLICATE_EVENT_ID"),
        ),
    ).cache()

    accepted = checked.filter(F.col("reject_reason").isNull()).drop(
        "event_count", "reject_reason"
    )
    rejected = checked.filter(F.col("reject_reason").isNotNull()).drop(
        "event_count"
    )

    print("Lignes acceptées", flush=True)
    accepted.show(truncate=False)
    print("Lignes en quarantaine", flush=True)
    rejected.show(truncate=False)

    accepted.write.format("delta").mode("overwrite").save(
        "s3a://curated/inventory-quality-demo/"
    )
    rejected.write.mode("overwrite").json(
        "s3a://staging/quarantine/inventory-quality-demo/"
    )

    report = checked.agg(
        F.count("*").alias("total"),
        F.count(F.when(F.col("reject_reason").isNull(), 1)).alias("accepted"),
        F.count("reject_reason").alias("rejected"),
    )
    print("Rapport qualité", flush=True)
    report.show()
    report.coalesce(1).write.mode("overwrite").json(
        "s3a://staging/quality-reports/inventory-quality-demo/"
    )
finally:
    spark.stop()
