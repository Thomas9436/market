"""Les deux cas d'usage temps réel de la boutique : panier abandonné, pic de fraude (volet 4).

Deuxième maillon du flux des clics. Il lit la zone `raw` alimentée par
`clicks_kafka_to_raw.py` et publie ce que l'onglet « Vue d'ensemble » affiche en
direct (`GET /v1/dashboard/shop-activity`).

**Panier abandonné — fenêtre de SESSION, pas fenêtre horaire.** Un panier
abandonné n'est pas un événement : c'est une *absence*. On ne peut donc pas le
déduire d'un message, il faut attendre qu'une session se termine sans passage en
caisse. D'où `session_window(occurred_at, GAP)` : Spark regroupe les clics d'un
même `session_id` tant qu'ils sont espacés de moins de GAP, et ferme la fenêtre
après GAP d'inactivité. C'est l'**état** du volet 4, et le **watermark** sur
`occurred_at` est ce qui autorise Spark à oublier cet état — sans lui, il
faudrait garder toutes les sessions depuis le premier jour en mémoire.

Conséquence assumée : une session encore ouverte au watermark n'est **pas
jugée**. Un visiteur qui vient d'ajouter au panier n'est pas un abandon, il est
en train d'acheter. Le relevé le dit (`openSessions`) au lieu de gonfler le
chiffre.

**Pic de fraude.** Règle métier : au moins SEUIL_REFUS paiements refusés pour
**le même client** en moins de FENETRE_FRAUDE. Un refus isolé est normal (la
règle des 200 € de `payment-service`) ; une rafale sur un même client, non.
Calculée par **fenêtre glissante** sur `raw/order-events/` — relue entièrement à
chaque passage, donc le relevé est le même quel que soit le nombre de rejeux.
Les refus ne portent pas le client (contrat `payment_refused`) : il est retrouvé
en joignant `order_created` sur `order_id`, ce qui est exactement ce que permet
une clé de partition par commande.

Idempotence : les sessions closes sont écrites par MERGE sur `session_id` dans
`staging/shop-sessions/`, et les deux relevés sont **recalculés** à partir de
cette table. Rejouer tout le topic ne change donc aucun chiffre (même stratégie
que ADR-013).

Lancement :

    spark-submit /work/shop_stream_usecases.py            # rattrape puis s'arrête
    spark-submit /work/shop_stream_usecases.py continu    # reste en écoute
"""
import datetime as dt
import json
import sys
import threading

from delta.tables import DeltaTable
from pyspark.sql import SparkSession, functions as F

RAW_CLICKS = "s3a://raw/click-events/"
RAW_ORDERS = "s3a://raw/order-events/"
SESSIONS_PATH = "s3a://staging/shop-sessions/"
CHECKPOINT_PATH = "s3a://staging/_checkpoints/shop-stream-usecases/"
ACTIVITY_PATH = "s3a://consumption/overview/shop-activity.json"

# Délai d'inactivité qui ferme une session, et retard accepté pour un clic.
# Les mêmes valeurs sont écrites dans data/streaming/event-producer/clicks.py :
# c'est ce qui rend le nombre d'abandons prédictible, donc vérifiable.
GAP = "20 minutes"
WATERMARK = "10 minutes"

# Pic de fraude : au moins 3 refus de paiement pour un même client en 15 min.
SEUIL_REFUS = 3
FENETRE_FRAUDE = "15 minutes"
GLISSEMENT_FRAUDE = "5 minutes"

# Les relevés affichables sont bornés ; les totaux, eux, restent exacts.
LISTE_MAX = 50

spark = (
    SparkSession.builder.appName("market-shop-stream-usecases")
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
    .config("spark.sql.shuffle.partitions", "4")
    .getOrCreate()
)

SESSIONS_SCHEMA = (
    "session_id STRING, session_start TIMESTAMP, session_end TIMESTAMP, clicks INT, "
    "product_views INT, searches INT, cart_adds INT, cart_removes INT, "
    "units_in_cart INT, checkout_started BOOLEAN, products ARRAY<INT>"
)


def redater(chemin: str) -> bool:
    """Battement : remet `generated_at` à l'heure sans recalculer le relevé.

    Renvoie False si le relevé n'existe pas encore (il faut alors le calculer).
    """
    jvm = spark.sparkContext._jvm
    path = jvm.org.apache.hadoop.fs.Path(chemin)
    filesystem = path.getFileSystem(spark.sparkContext._jsc.hadoopConfiguration())
    if not filesystem.exists(path):
        return False
    flux = filesystem.open(path)
    try:
        octets = jvm.org.apache.commons.io.IOUtils.toByteArray(flux)
    finally:
        flux.close()
    releve = json.loads(bytes(octets).decode("utf-8"))
    releve["generated_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    ecrire_json(chemin, releve)
    return True


def ecrire_json(chemin: str, contenu: dict) -> None:
    """Écrit UN objet JSON (et non un dossier de part-files), via le FileSystem Hadoop.

    L'API lit un objet nommé, et l'écriture se fait en une fois : le BFF ne voit
    jamais un relevé à moitié écrit.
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


def en_texte(valeur):
    """Horodatage ISO 8601 en UTC, ou valeur telle quelle."""
    if hasattr(valeur, "strftime"):
        return valeur.strftime("%Y-%m-%dT%H:%M:%SZ")
    return valeur


def pics_de_fraude() -> tuple[list[dict], int]:
    """Rafales de refus de paiement par client, en fenêtre glissante."""
    if not DeltaTable.isDeltaTable(spark, RAW_ORDERS):
        print(f"{RAW_ORDERS} absent : pas de recherche de pic de fraude "
              "(lancez `python market.py stream-orders`).", flush=True)
        return [], 0

    evenements = spark.read.format("delta").load(RAW_ORDERS)
    # Un `event_id` rejoué ne doit pas compter deux fois dans la rafale.
    refus = (
        evenements.filter(F.col("event_type") == "payment_refused")
        .dropDuplicates(["event_id"])
        .select("order_id", "order_ref", "occurred_at", "reason", "total_cents")
    )
    clients = (
        evenements.filter(F.col("event_type") == "order_created")
        .dropDuplicates(["event_id"])
        .select("order_id", "customer_ref")
    )

    rafales = (
        refus.join(clients, "order_id", "left")
        .withColumn("customer_ref", F.coalesce("customer_ref", F.lit("inconnu")))
        .groupBy(F.window("occurred_at", FENETRE_FRAUDE, GLISSEMENT_FRAUDE), "customer_ref")
        .agg(
            F.count("*").alias("refused_count"),
            F.sum("total_cents").alias("refused_cents"),
            F.max("occurred_at").alias("last_seen_at"),
            F.sort_array(F.collect_set("order_ref")).alias("order_refs"),
            F.sort_array(F.collect_set("reason")).alias("reasons"),
        )
        .filter(F.col("refused_count") >= SEUIL_REFUS)
    )

    # Une même rafale apparaît dans plusieurs fenêtres glissantes : on garde,
    # par client, la fenêtre la plus fournie (puis la plus récente). Sinon le
    # dashboard afficherait trois fois la même alerte.
    retenues = (
        rafales.orderBy(F.col("refused_count").desc(), F.col("window.start").desc())
        .dropDuplicates(["customer_ref"])
        .orderBy(F.col("last_seen_at").desc())
    )

    lignes = [
        {
            "kind": "FRAUD_SPIKE",
            "severity": "CRITIQUE",
            "customer_ref": ligne["customer_ref"],
            "refused_count": ligne["refused_count"],
            "refused_cents": int(ligne["refused_cents"] or 0),
            "window_start": en_texte(ligne["window"]["start"]),
            "window_end": en_texte(ligne["window"]["end"]),
            "last_seen_at": en_texte(ligne["last_seen_at"]),
            "order_refs": ligne["order_refs"][:10],
            "reasons": ligne["reasons"],
        }
        for ligne in retenues.limit(LISTE_MAX).collect()
    ]
    return lignes, retenues.count()


def publier_activite() -> None:
    """Recalcule le relevé servi par `GET /v1/dashboard/shop-activity`."""
    sessions = spark.read.format("delta").load(SESSIONS_PATH)
    total = sessions.count()

    avec_panier = sessions.filter(F.col("cart_adds") > 0)
    passees_en_caisse = avec_panier.filter(F.col("checkout_started"))
    abandonnees = avec_panier.filter(~F.col("checkout_started"))

    nb_panier = avec_panier.count()
    nb_caisse = passees_en_caisse.count()
    nb_abandon = abandonnees.count()

    liste_abandons = [
        {
            "kind": "ABANDONED_CART",
            "severity": "ALERTE",
            "session_id": ligne["session_id"],
            "session_start": en_texte(ligne["session_start"]),
            "last_seen_at": en_texte(ligne["session_end"]),
            "clicks": ligne["clicks"],
            "cart_adds": ligne["cart_adds"],
            "units_in_cart": ligne["units_in_cart"],
            "products": sorted(ligne["products"] or [])[:10],
        }
        # Les abandons les plus récents d'abord : c'est sur ceux-là qu'une
        # relance a encore un sens.
        for ligne in abandonnees.orderBy(F.col("session_end").desc())
        .limit(LISTE_MAX).collect()
    ]

    fraudes, nb_fraude = pics_de_fraude()

    produits = (
        sessions.select(F.explode_outer("products").alias("product_id"))
        .filter(F.col("product_id").isNotNull())
        .groupBy("product_id").count()
        .orderBy(F.col("count").desc())
        .limit(10)
        .collect()
    )

    releve = {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "window": {"session_gap": GAP, "watermark": WATERMARK},
        "funnel": {
            "closed_sessions": total,
            "sessions_with_cart": nb_panier,
            "checkouts_started": nb_caisse,
            "abandoned_carts": nb_abandon,
            "abandon_rate_pct": round(100.0 * nb_abandon / nb_panier, 1) if nb_panier else None,
            "first_session_at": en_texte(sessions.agg(F.min("session_start")).first()[0]),
            "last_session_at": en_texte(sessions.agg(F.max("session_end")).first()[0]),
        },
        "counts": {"abandoned_carts": nb_abandon, "fraud_spikes": nb_fraude},
        "truncated": nb_abandon > LISTE_MAX or nb_fraude > LISTE_MAX,
        "abandoned_carts": liste_abandons,
        "fraud_spikes": fraudes,
        "top_products_viewed": [
            {"product_id": ligne["product_id"], "sessions": ligne["count"]} for ligne in produits
        ],
    }
    ecrire_json(ACTIVITY_PATH, releve)
    print(f"\n{total} session(s) close(s) | {nb_panier} avec panier | "
          f"{nb_caisse} passée(s) en caisse | {nb_abandon} panier(s) abandonné(s) | "
          f"{nb_fraude} pic(s) de fraude", flush=True)
    print(f"Relevé publié dans {ACTIVITY_PATH}", flush=True)


# Un relancement sans nouveau clic ne déclenche aucun micro-lot : on le retient
# pour republier quand même le relevé à la fin (le calcul est idempotent).
lots_traites = 0

# Mode continu : republication de l'instantané quand aucun lot n'arrive.
BATTEMENT_S = 60


def _traiter_lot(lot, batch_id):
    """MERGE des sessions closes du lot, puis republication du relevé.

    `session_id` suffit comme clé : une fenêtre de session fermée ne se
    réouvre pas (un clic plus tardif que le watermark est écarté). Le MERGE rend
    quand même l'écriture idempotente si le même lot est rejoué après un arrêt
    brutal entre l'écriture et la validation du checkpoint.
    """
    global lots_traites
    lots_traites += 1

    if DeltaTable.isDeltaTable(spark, SESSIONS_PATH):
        (
            DeltaTable.forPath(spark, SESSIONS_PATH)
            .alias("connues")
            .merge(lot.alias("nouvelles"), "connues.session_id = nouvelles.session_id")
            .whenMatchedUpdateAll()
            .whenNotMatchedInsertAll()
            .execute()
        )
    else:
        lot.write.format("delta").mode("errorifexists").save(SESSIONS_PATH)

    print(f"Lot {batch_id} | {lot.count()} session(s) close(s) ajoutée(s)", flush=True)
    publier_activite()



# Un seul écrivain à la fois. En mode continu, la republication périodique
# (fil principal) et un micro-lot (fil de rappel de Spark) écrivent les MÊMES
# fichiers de `consumption` ; sans verrou, deux écritures « overwrite »
# simultanées se marchent dessus (fichiers temporaires effacés par l'autre).
VERROU = threading.Lock()


def traiter_lot(lot, batch_id):
    with VERROU:
        _traiter_lot(lot, batch_id)


try:
    spark.sparkContext.setLogLevel("WARN")

    clics = (
        spark.readStream.format("delta").load(RAW_CLICKS)
        .filter(
            (F.col("event_type") == "click")
            & F.col("occurred_at").isNotNull()
            & F.col("session_id").isNotNull()
            & F.col("action").isNotNull()
        )
        # Watermark AVANT la déduplication : c'est lui qui borne l'état retenu
        # pour reconnaître un `event_id` déjà vu, et qui ferme les fenêtres.
        .withWatermark("occurred_at", WATERMARK)
        .dropDuplicatesWithinWatermark(["event_id"])
    )

    sessions = (
        clics.groupBy(F.session_window("occurred_at", GAP), "session_id")
        .agg(
            F.count("*").alias("clicks"),
            F.sum(F.when(F.col("action") == "product_view", 1).otherwise(0)).alias("product_views"),
            F.sum(F.when(F.col("action") == "search", 1).otherwise(0)).alias("searches"),
            F.sum(F.when(F.col("action") == "add_to_cart", 1).otherwise(0)).alias("cart_adds"),
            F.sum(F.when(F.col("action") == "remove_from_cart", 1).otherwise(0)).alias("cart_removes"),
            F.sum(
                F.when(F.col("action") == "add_to_cart", F.coalesce(F.col("quantity"), F.lit(1)))
                .when(F.col("action") == "remove_from_cart", -F.coalesce(F.col("quantity"), F.lit(1)))
                .otherwise(0)
            ).alias("units_in_cart"),
            # Le passage en caisse est ce qui distingue un panier abandonné d'un
            # panier transformé. `max` sur un booléen n'existe pas : on somme.
            F.sum(F.when(F.col("action") == "checkout_start", 1).otherwise(0)).alias("checkouts"),
            F.sort_array(
                F.collect_set(F.when(F.col("action") == "add_to_cart", F.col("product_id")))
            ).alias("products"),
        )
        .select(
            "session_id",
            F.col("session_window.start").alias("session_start"),
            F.col("session_window.end").alias("session_end"),
            "clicks", "product_views", "searches", "cart_adds", "cart_removes",
            F.greatest(F.col("units_in_cart"), F.lit(0)).cast("int").alias("units_in_cart"),
            (F.col("checkouts") > 0).alias("checkout_started"),
            F.filter(F.col("products"), lambda p: p.isNotNull()).alias("products"),
        )
    )

    ecriture = (
        # `append` : une fenêtre de session n'est écrite qu'une fois FERMÉE,
        # donc le verdict « abandonné » est définitif et jamais corrigé après
        # coup à l'écran.
        sessions.writeStream.outputMode("append")
        .foreachBatch(traiter_lot)
        .option("checkpointLocation", CHECKPOINT_PATH)
    )
    query = (
        ecriture.trigger(processingTime="5 seconds").start()
        if len(sys.argv) > 1 and sys.argv[1] == "continu"
        else ecriture.trigger(availableNow=True).start()
    )

    def sans_nouveau_lot() -> None:
        """Aucun micro-lot depuis le dernier passage : on republie quand même."""
        if not DeltaTable.isDeltaTable(spark, SESSIONS_PATH):
            print("Aucune session close : table créée vide, relevé publié à zéro.", flush=True)
            spark.createDataFrame([], SESSIONS_SCHEMA).write.format("delta").save(SESSIONS_PATH)
        else:
            print("Aucune nouvelle session close (checkpoint à jour) : relevé republié.",
                  flush=True)
        publier_activite()

    if len(sys.argv) > 1 and sys.argv[1] == "continu":
        # Mode continu : la requête ne s'arrête jamais. Toutes les
        # BATTEMENT_S secondes sans nouveau lot, l'instantané est republié :
        # sa date dit alors « le job tourne, rien de neuf », et l'alerte de
        # relevé périmé ne se déclenche que si le job est vraiment arrêté.
        deja, premier = 0, True
        while not query.awaitTermination(BATTEMENT_S):
            if lots_traites == deja:
                with VERROU:
                    # Le premier battement calcule tout ; les suivants ne font
                    # que redater le relevé (rien n'a bougé), en une seconde
                    # au lieu d'une minute de verrou qui retardait les lots.
                    if premier or not redater(ACTIVITY_PATH):
                        sans_nouveau_lot()
                    else:
                        print("Rien de nouveau : relevé redaté.", flush=True)
            premier = False
            deja = lots_traites
    else:
        query.awaitTermination()
        if lots_traites == 0:
            sans_nouveau_lot()
finally:
    spark.stop()
