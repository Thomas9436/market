"""Ingestion streaming des clics de la boutique : Kafka -> zone `raw` (volet 4).

Troisième jumeau de `orders_kafka_to_raw.py` et `stock_kafka_to_raw.py`, et même
discipline : la zone `raw` garde **ce que Kafka a livré**, doublons compris,
avec les coordonnées du message (partition, offset). Trier, dédoublonner et
juger appartient aux zones suivantes.

Producteurs : le BFF de `ui/shop/` pour un vrai visiteur, et
`data/streaming/event-producer/` pour fabriquer du trafic en nombre.
Contrats : contracts/events/envelope.json et contracts/events/click.json.

Ce job publie en plus le **suivi du flux** exigé par le volet 4
(`consumption/overview/stream-health/clics.json`) : messages publiés, messages
ingérés, retard (`lag`), débit sur la dernière minute et messages hors contrat.
Un fichier par flux, et non un fichier commun : trois jobs écrivent, et deux
écritures concurrentes sur le même objet en écraseraient une.

Lancement (voir le README de ce dossier) :

    spark-submit /work/clicks_kafka_to_raw.py            # rattrape puis s'arrête
    spark-submit /work/clicks_kafka_to_raw.py continu    # reste en écoute
"""
import datetime as dt
import json
import sys

from delta.tables import DeltaTable
from pyspark.sql import SparkSession, functions as F

TOPIC = "market.shop.clicks"
RAW_PATH = "s3a://raw/click-events/"
CHECKPOINT_PATH = "s3a://staging/_checkpoints/clicks-kafka-to-raw/"
HEALTH_PATH = "s3a://consumption/overview/stream-health/clics.json"

# Mode continu : intervalle de republication du suivi du flux.
SUIVI_S = 30

spark = (
    SparkSession.builder.appName("market-clicks-kafka-to-raw")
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

PAYLOAD_SCHEMA = (
    "session_id STRING, action STRING, page_type STRING, "
    "product_id INT, quantity INT, search_terms STRING"
)


def ecrire_json(chemin: str, contenu: dict) -> None:
    """Écrit UN objet JSON (et non un dossier de part-files), via le FileSystem Hadoop."""
    jvm = spark.sparkContext._jvm
    hadoop_conf = spark.sparkContext._jsc.hadoopConfiguration()
    path = jvm.org.apache.hadoop.fs.Path(chemin)
    filesystem = path.getFileSystem(hadoop_conf)
    flux = filesystem.create(path, True)
    try:
        flux.write(bytearray(json.dumps(contenu, ensure_ascii=False).encode("utf-8")))
    finally:
        flux.close()


try:
    spark.sparkContext.setLogLevel("WARN")

    messages = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", "kafka:9092")
        .option("subscribe", TOPIC)
        .option("startingOffsets", "earliest")
        .load()
    )

    enveloppe = F.col("value").cast("string")
    clics = messages.select(
        F.get_json_object(enveloppe, "$.event_id").alias("event_id"),
        F.get_json_object(enveloppe, "$.event_type").alias("event_type"),
        F.try_to_timestamp(F.get_json_object(enveloppe, "$.occurred_at")).alias("occurred_at"),
        F.get_json_object(enveloppe, "$.producer").alias("producer"),
        # `aggregate_id` = session_id, et c'est la clé de partition : le parcours
        # d'un visiteur reste ordonné, ce qui rend le panier abandonné calculable.
        F.get_json_object(enveloppe, "$.aggregate_id").alias("session_key"),
        F.from_json(F.get_json_object(enveloppe, "$.payload"), PAYLOAD_SCHEMA).alias("payload"),
        F.col("partition").alias("kafka_partition"),
        F.col("offset").alias("kafka_offset"),
        F.col("timestamp").alias("kafka_timestamp"),
        F.current_timestamp().alias("ingested_at"),
    ).select(
        "event_id", "event_type", "occurred_at", "producer", "session_key",
        "payload.*", "kafka_partition", "kafka_offset", "kafka_timestamp", "ingested_at",
    )

    ecriture = (
        clics.writeStream.format("delta")
        .outputMode("append")
        .option("path", RAW_PATH)
        .option("checkpointLocation", CHECKPOINT_PATH)
    )
    query = (
        ecriture.trigger(processingTime="5 seconds").start()
        if len(sys.argv) > 1 and sys.argv[1] == "continu"
        else ecriture.trigger(availableNow=True).start()
    )

    def publier_suivi():
        """Suivi du flux (volet 4) : publiés, ingérés, doublons, retard, débit.

        Appelé une fois en fin de rattrapage, ou toutes les SUIVI_S secondes en
        mode continu : sans cela, un job qui ne s'arrête jamais ne publierait
        jamais son suivi, et l'écran le croirait en panne."""
        if not DeltaTable.isDeltaTable(spark, RAW_PATH):
            print("Zone raw encore vide : suivi publié au premier message.", flush=True)
            return None
        # Le checkpoint d'ingestion a pu être créé avec les 200 partitions par
        # défaut de Spark, qu'il réimpose à la session au démarrage de la
        # requête : sans ce rappel, compter quelques dizaines de lignes lançait
        # 200 tâches toutes les 30 secondes.
        spark.conf.set("spark.sql.shuffle.partitions", "4")
        # UNE version Delta pour tous les chiffres du suivi : en continu, un
        # micro-lot peut s'écrire pendant qu'on compte, et deux lectures
        # successives verraient deux tables différentes (plus d'event_id
        # distincts que de lignes, par exemple).
        version = DeltaTable.forPath(spark, RAW_PATH).history(1).first()["version"]
        total = (spark.read.format("delta").option("versionAsOf", version)
                 .load(RAW_PATH).cache())
        lignes = total.count()
        distincts = total.select("event_id").distinct().count()
        print(f"\n{RAW_PATH} : {lignes} ligne(s), {distincts} event_id distinct(s) "
              f"-> {lignes - distincts} doublon(s) conservé(s) tels que livrés", flush=True)

        # Un clic sans temps d'événement ou sans action ne peut pas entrer dans une
        # fenêtre de session : il est compté ici (volet 4 : « erreurs »), et écarté
        # par le job suivant plutôt que de fausser un relevé en silence.
        hors_contrat = total.filter(
            F.col("occurred_at").isNull() | F.col("action").isNull() | F.col("session_id").isNull()
        ).count()

        # Le topic, lu en batch : ce qu'il contient face à ce qui a été ingéré.
        publies_df = (
            spark.read.format("kafka")
            .option("kafka.bootstrap.servers", "kafka:9092")
            .option("subscribe", TOPIC)
            .option("startingOffsets", "earliest")
            .option("endingOffsets", "latest")
            .load()
            .select("timestamp")
        )
        publies_df.cache()
        publies = publies_df.count()

        # Débit : mesuré sur la dernière minute d'activité du topic (heure de
        # réception par le broker), pas sur la durée du job — un rattrapage de
        # quatre heures en dix secondes n'est pas un débit.
        debit = 0.0
        dernier_message = None
        if publies:
            dernier_message = publies_df.agg(F.max("timestamp")).first()[0]
            recents = publies_df.filter(
                F.col("timestamp") >= F.lit(dernier_message) - F.expr("INTERVAL 1 MINUTE")
            ).count()
            debit = round(recents / 60.0, 2)

        retard = publies - distincts
        print(f"{TOPIC} : {publies} message(s) publié(s) — retard d'ingestion : {retard} message(s)",
              flush=True)
        print(f"Débit sur la dernière minute du topic : {debit} message(s)/s", flush=True)
        if hors_contrat:
            print(f"Attention : {hors_contrat} message(s) hors contrat (temps ou action absents).",
                  flush=True)

        ecrire_json(HEALTH_PATH, {
            "flux": "clics",
            "topic": TOPIC,
            "job": "clicks_kafka_to_raw.py",
            "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "messages_published": publies,
            "messages_ingested": distincts,
            "rows_raw": lignes,
            "duplicates_kept": lignes - distincts,
            "lag_messages": retard,
            "messages_per_second": debit,
            "invalid_messages": hors_contrat,
            # La session Spark est en UTC : on le DIT dans l'horodatage, au lieu de
            # publier une date sans fuseau (convention du projet : ISO 8601 + fuseau).
            "last_message_at": (dernier_message.strftime("%Y-%m-%dT%H:%M:%SZ")
                                if dernier_message else None),
        })
        print(f"Suivi du flux publié dans {HEALTH_PATH}", flush=True)
        publies_df.unpersist()
        return total

    if len(sys.argv) > 1 and sys.argv[1] == "continu":
        # Mode continu : la requête ne s'arrête jamais, le suivi est donc
        # republié à intervalle fixe. Une panne de la requête lève ici son
        # exception, et le superviseur (live.py) relance le job.
        while not query.awaitTermination(SUIVI_S):
            photo = publier_suivi()
            if photo is not None:
                photo.unpersist()  # une photo par passage : ne pas les accumuler
    else:
        query.awaitTermination()
        total = publier_suivi()
        if total is not None:
            total.groupBy("action").count().orderBy(F.col("count").desc()).show(truncate=False)
finally:
    spark.stop()
