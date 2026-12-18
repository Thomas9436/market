from pyspark.sql import SparkSession

spark = (
    SparkSession.builder.appName("market-inventory-kafka-to-raw")
    .config("spark.ui.enabled", "false")
    .config("spark.hadoop.fs.s3a.endpoint", "http://minio:9000")
    .config("spark.hadoop.fs.s3a.path.style.access", "true")
    .config("spark.hadoop.fs.s3a.connection.ssl.enabled", "false")
    .config(
        "spark.hadoop.fs.s3a.aws.credentials.provider",
        "com.amazonaws.auth.EnvironmentVariableCredentialsProvider",
    )
    .getOrCreate()
)

try:
    messages = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", "kafka:9092")
        .option("subscribe", "market.inventory.snapshots.test")
        .option("startingOffsets", "earliest")
        .load()
    )

    query = (
        messages.selectExpr("CAST(value AS STRING) AS payload", "partition", "offset")
        .writeStream.format("json")
        .outputMode("append")
        .option("path", "s3a://raw/inventory-events/")
        .option(
            "checkpointLocation",
            "s3a://staging/_checkpoints/inventory-kafka-to-raw/",
        )
        .trigger(processingTime="5 seconds")
        .start()
    )
    query.awaitTermination()
finally:
    spark.stop()