"""Ingestion streaming des mouvements de stock : Kafka -> zone `raw` (volet 4).

Premier maillon du flux logistique en temps réel. Ce job ne juge rien et ne
déduplique rien : la zone `raw` garde **ce que Kafka a livré**, doublons
compris, avec les coordonnées du message (partition, offset). C'est ce qui
permet de rejouer le pipeline plus tard sans relire Kafka, et de prouver que la
déduplication du job suivant sert bien à quelque chose.

Producteur des messages : `stock-service` (motif outbox, ADR-006). Contrat :
contracts/events/stock_changed.json.

Ce job publie en plus le **suivi du flux** exigé par le volet 4
(`consumption/overview/stream-health/<flux>.json`) : messages publiés, messages
ingérés, retard (`lag`), débit sur la dernière minute et messages hors contrat.
Le retard ne peut pas venir de `kafka-exporter` : les jobs Spark gardent leurs
offsets dans leur checkpoint, pas dans un groupe de consommateurs.

Lancement (voir le README de ce dossier) :

    spark-submit /work/stock_kafka_to_raw.py            # rattrape puis s'arrête
    spark-submit /work/stock_kafka_to_raw.py continu    # reste en écoute
"""
import datetime as dt
import json
import sys

from delta.tables import DeltaTable
from pyspark.sql import SparkSession, functions as F

TOPIC = "market.stock.events"
RAW_PATH = "s3a://raw/stock-events/"
FLUX = "stock"
JOB = "stock_kafka_to_raw.py"
HEALTH_PATH = "s3a://consumption/overview/stream-health/stock.json"
CHECKPOINT_PATH = "s3a://staging/_checkpoints/stock-kafka-to-raw/"

# Mode continu : intervalle de republication du suivi du flux.
SUIVI_S = 30

spark = (
    SparkSession.builder.appName("market-stock-kafka-to-raw")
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


def ecrire_json(chemin: str, contenu: dict) -> None:
    """Écrit UN objet JSON (et non un dossier de part-files), via le FileSystem Hadoop.

    Sert au suivi du flux exigé par le volet 4 : un objet par flux, parce que
    trois jobs d'ingestion publient et que deux écritures concurrentes sur le
    même objet en écraseraient une.
    """
    jvm = spark.sparkContext._jvm
    hadoop_conf = spark.sparkContext._jsc.hadoopConfiguration()
    path = jvm.org.apache.hadoop.fs.Path(chemin)
    filesystem = path.getFileSystem(hadoop_conf)
    flux = filesystem.create(path, True)
    try:
        flux.write(bytearray(json.dumps(contenu, ensure_ascii=False).encode("utf-8")))
    finally:
        flux.close()


# Charge utile de stock_changed.json. `from_json` renvoie null sur un champ
# absent : un message hors contrat ne fait pas tomber le job, il est repéré au
# passage en `staging` (contrôle qualité) parce que ses champs sont vides.
PAYLOAD_SCHEMA = (
    "warehouse_id INT, product_id INT, movement_type STRING, quantity_delta INT, "
    "quantity INT, reserved INT, available INT, order_id BIGINT"
)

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
    evenements = messages.select(
        F.get_json_object(enveloppe, "$.event_id").alias("event_id"),
        F.get_json_object(enveloppe, "$.event_type").alias("event_type"),
        # Heure du mouvement en base, pas de la publication : c'est elle qui
        # sert de temps d'événement au watermark du job suivant.
        F.try_to_timestamp(F.get_json_object(enveloppe, "$.occurred_at")).alias("occurred_at"),
        F.get_json_object(enveloppe, "$.producer").alias("producer"),
        F.get_json_object(enveloppe, "$.aggregate_id").cast("int").alias("warehouse_key"),
        F.from_json(F.get_json_object(enveloppe, "$.payload"), PAYLOAD_SCHEMA).alias("payload"),
        enveloppe.alias("raw_envelope"),
        F.col("partition").alias("kafka_partition"),
        F.col("offset").alias("kafka_offset"),
        F.col("timestamp").alias("kafka_timestamp"),
        F.current_timestamp().alias("ingested_at"),
    ).select("event_id", "event_type", "occurred_at", "producer", "warehouse_key", "payload.*",
             "raw_envelope", "kafka_partition", "kafka_offset", "kafka_timestamp", "ingested_at")

    ecriture = (
        evenements.writeStream.format("delta")
        .outputMode("append")
        .option("path", RAW_PATH)
        .option("checkpointLocation", CHECKPOINT_PATH)
    )
    # Le checkpoint retient les offsets lus : relancé après un arrêt, le job
    # reprend où il s'était arrêté, sans relire ni perdre de message.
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

        # Retard d'ingestion, en clair : ce que le topic contient aujourd'hui face à
        # ce qui a été dédupliqué dans la zone `raw`. Ce n'est pas encore le `lag`
        # d'un groupe de consommateurs exposé à Prometheus (étape 7), mais c'est le
        # même chiffre, lisible sans outil.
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
        retard = publies - distincts
        print(f"{TOPIC} : {publies} message(s) publié(s) — retard d'ingestion : "
              f"{retard} message(s)", flush=True)

        # Débit : mesuré sur la dernière minute d'activité du topic (heure de
        # réception par le broker), pas sur la durée du job — un rattrapage de
        # plusieurs heures en dix secondes n'est pas un débit.
        debit = 0.0
        dernier_message = None
        if publies:
            dernier_message = publies_df.agg(F.max("timestamp")).first()[0]
            recents = publies_df.filter(
                F.col("timestamp") >= F.lit(dernier_message) - F.expr("INTERVAL 1 MINUTE")
            ).count()
            debit = round(recents / 60.0, 2)
        print(f"Débit sur la dernière minute du topic : {debit} message(s)/s", flush=True)

        # Un message sans temps d'événement ne peut entrer dans aucune fenêtre : il
        # est compté ici (volet 4 : « erreurs »), pas passé sous silence.
        hors_contrat = total.filter(
            F.col("occurred_at").isNull() | F.col("event_id").isNull()
        ).count()
        if hors_contrat:
            print(f"Attention : {hors_contrat} message(s) hors contrat.", flush=True)

        ecrire_json(HEALTH_PATH, {
            "flux": FLUX,
            "topic": TOPIC,
            "job": JOB,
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
            total.orderBy("occurred_at").select(
                "occurred_at", "warehouse_key", "product_id", "movement_type",
                "quantity_delta", "quantity", "reserved", "available",
            ).show(20, truncate=False)
finally:
    spark.stop()
