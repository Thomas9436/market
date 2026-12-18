from pyspark.sql import SparkSession, functions as F

SOURCE = "s3a://raw/minio-smoke.csv"
DESTINATION = "s3a://staging/minio-smoke/"


def main() -> None:
    spark = (
        SparkSession.builder.appName("market-minio-smoke")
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
        spark.sparkContext.setLogLevel("WARN")
        source = spark.read.csv(
            SOURCE,
            header=True,
            mode="FAILFAST",
            enforceSchema=False,
            schema="warehouse_id STRING, stock INT, capacity INT",
        )
        print(f"Entrée : {SOURCE}", flush=True)
        source.show(truncate=False)

        result = source.withColumn(
            "fill_rate_pct",
            F.when(F.col("capacity") > 0, F.round(100.0 * F.col("stock") / F.col("capacity"), 2)),
        ).orderBy("warehouse_id")

        result = result.withColumn(
            "is_over_capacity_threshold",
            F.when(
                F.col("capacity") > 0,
                F.col("stock") / F.col("capacity") > 0.90,
            ),
        )        

        print("Taux de remplissage (%)", flush=True)
        
        result.show(truncate=False)
        result.coalesce(1).write.csv(DESTINATION, header=True, mode="overwrite")
        print(f"Résultat écrit dans {DESTINATION}", flush=True)
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
