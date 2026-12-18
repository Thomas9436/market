from delta.tables import DeltaTable
from pyspark.errors import AnalysisException
from pyspark.sql import DataFrame, SparkSession, functions as F
from pyspark.sql.window import Window

from inventory_quality import inventory_reject_reason

spark = (
    SparkSession.builder.appName("market-inventory-raw-to-staging")
    .config("spark.ui.enabled", "false")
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

spark.sparkContext.setLogLevel("WARN")
RAW_PATH = "s3a://raw/inventory-events/"
HISTORY_PATH = "s3a://staging/inventory-fill-rates/"
CURRENT_PATH = "s3a://staging/inventory-current/"
CURATED_PATH = "s3a://curated/inventory-fill-rates/"
CONSUMPTION_PATH = "s3a://consumption/inventory-current/"
QUARANTINE_PATH = "s3a://staging/quarantine/inventory-events/"
QUALITY_REPORT_PATH = "s3a://staging/quality-reports/inventory-events/"
RAW_SCHEMA = "payload STRING, partition INT, offset BIGINT"
PAYLOAD_SCHEMA = (
    "event_id STRING, warehouse_id STRING, stock INT, capacity INT, corrupt_payload STRING"
)


def check_inventory(raw: DataFrame) -> DataFrame:
    parsed = raw.select(
        "payload",
        "partition",
        "offset",
        F.from_json(
            "payload",
            PAYLOAD_SCHEMA,
            {"columnNameOfCorruptRecord": "corrupt_payload"},
        ).alias("event"),
    ).select("payload", "partition", "offset", "event.*")
    checked = parsed.withColumn(
        "reject_reason",
        F.coalesce(
            F.when(F.col("corrupt_payload").isNotNull(), "INVALID_PAYLOAD"),
            inventory_reject_reason(),
        ),
    )
    # Un rejeu ne doit pas invalider le premier événement recevable.
    by_event = Window.partitionBy("event_id").orderBy(
        F.col("reject_reason").isNotNull(), "partition", "offset"
    )
    return (
        checked.withColumn("event_rank", F.row_number().over(by_event))
        .withColumn(
            "reject_reason",
            F.coalesce(
                F.col("reject_reason"),
                F.when(F.col("event_rank") > 1, "DUPLICATE_EVENT_ID"),
            ),
        )
        .drop("event_rank", "corrupt_payload")
    )


def write_quality_outputs(checked: DataFrame) -> None:
    rejected = checked.filter(F.col("reject_reason").isNotNull())
    rejected.write.mode("overwrite").json(QUARANTINE_PATH)

    counts = checked.agg(
        F.count("*").alias("total"),
        F.count(F.when(F.col("reject_reason").isNull(), 1)).alias("accepted"),
        F.count("reject_reason").alias("rejected"),
    )
    reasons = rejected.groupBy("reject_reason").count().agg(
        F.sort_array(
            F.collect_list(F.struct("reject_reason", "count"))
        ).alias("reasons")
    )
    counts.crossJoin(reasons).coalesce(1).write.mode("overwrite").json(
        QUALITY_REPORT_PATH
    )


def read_if_present(path: str, file_format: str) -> DataFrame | None:
    if file_format == "delta" and not DeltaTable.isDeltaTable(spark, path):
        return None

    try:
        return spark.read.format(file_format).load(path)
    except AnalysisException as error:
        if error.getErrorClass() != "PATH_NOT_FOUND":
            raise
        return None


def publish_snapshot(snapshot: DataFrame, path: str, file_format: str) -> None:
    previous = read_if_present(path, file_format)
    if previous is not None:
        previous = previous.select(*snapshot.columns)
        differences = snapshot.exceptAll(previous).unionByName(
            previous.exceptAll(snapshot)
        )
        if differences.isEmpty():
            return

    mode = "errorifexists" if previous is None else "overwrite"
    snapshot.write.format(file_format).mode(mode).save(path)


def rebuild_snapshot(raw: DataFrame) -> None:
    checked = check_inventory(raw).cache()
    try:
        write_quality_outputs(checked)
        accepted = checked.filter(F.col("reject_reason").isNull()).drop(
            "payload", "partition", "reject_reason"
        )
        publish_inventory(accepted)
    finally:
        checked.unpersist()


def publish_inventory(inventory: DataFrame) -> None:
    stock = F.col("stock")
    capacity = F.col("capacity")

    result = inventory.withColumn(
        "fill_rate_pct",
        F.when(capacity > 0, F.round(100.0 * stock / capacity, 2)),
    ).withColumn(
        "is_over_capacity_threshold",
        F.when(capacity > 0, stock / capacity > 0.90),
    )

    result.write.mode("overwrite").parquet(HISTORY_PATH)
    publish_snapshot(result, CURATED_PATH, "delta")
    curated = spark.read.format("delta").load(CURATED_PATH)

    latest_per_warehouse = Window.partitionBy("warehouse_id").orderBy(
        F.col("offset").desc()
    )

    current = (
        curated.withColumn("row_num", F.row_number().over(latest_per_warehouse))
        .filter(F.col("row_num") == 1)
        .drop("row_num")
    )

    publish_snapshot(current, CURRENT_PATH, "parquet")
    publish_snapshot(current, CONSUMPTION_PATH, "parquet")
    print("État actuel relu dans consumption", flush=True)
    spark.read.parquet(CONSUMPTION_PATH).show(truncate=False)


def process_batch(_new_files: DataFrame, batch_id: int) -> None:
    print(f"Nouveau lot : {batch_id}", flush=True)
    rebuild_snapshot(spark.read.schema(RAW_SCHEMA).json(RAW_PATH))


def bootstrap_outputs() -> None:
    if (
        DeltaTable.isDeltaTable(spark, CURATED_PATH)
        and read_if_present(CONSUMPTION_PATH, "parquet") is not None
    ):
        return

    try:
        raw = spark.read.schema(RAW_SCHEMA).json(RAW_PATH)
    except AnalysisException as error:
        if error.getErrorClass() != "PATH_NOT_FOUND":
            raise
        return
    if not raw.isEmpty():
        rebuild_snapshot(raw)

try:
    bootstrap_outputs()
    incoming = (
        spark.readStream
        .schema(RAW_SCHEMA)
        .json(RAW_PATH)
    )

    query = (
        incoming.writeStream
        .foreachBatch(process_batch)
        .option(
            "checkpointLocation",
            "s3a://staging/_checkpoints/inventory-raw-to-staging/",
        )
        .trigger(processingTime="5 seconds")
        .start()
    )
    query.awaitTermination()
finally:
    spark.stop()
