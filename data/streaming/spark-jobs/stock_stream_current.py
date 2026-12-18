"""Stock courant par entrepôt, en continu : `raw` -> `staging` -> `consumption` (volet 4).

Deuxième maillon du flux logistique. Il lit les mouvements déposés dans la zone
`raw` par `stock_kafka_to_raw.py` et tient à jour l'état du stock, puis publie
le taux de remplissage des entrepôts que sert l'onglet Logistique
(`GET /v1/dashboard/logistics`).

Les trois exigences du volet 4 démontrées ici :

- **watermark** sur `occurred_at` (temps du mouvement, pas de la publication) :
  l'état n'est pas gardé indéfiniment en mémoire ; un mouvement qui arrive plus
  de WATERMARK en retard est ignoré plutôt que de corriger un passé déjà publié.
- **déduplication sur `event_id`** : la publication par outbox est « au moins
  une fois » (ADR-006). `dropDuplicatesWithinWatermark` écarte un message rejoué
  en ne gardant qu'un état borné par le watermark.
- **checkpoint** : relancé après un arrêt brutal, le job reprend à l'endroit
  exact de la zone `raw` où il s'était arrêté — ni perte, ni double comptage
  (le MERGE ci-dessous est de toute façon idempotent).

Pourquoi un socle batch ? Un message `stock_changed` porte l'état APRÈS
mouvement d'un couple (produit, entrepôt), donc le flux connaît seulement les
produits qui ont bougé depuis sa mise en route. Le stock des autres vient de la
photo batch `curated/postgres/stock/` (exportée de PostgreSQL par
`python market.py lake-run`). Le flux prend le pas sur la photo dès qu'un
produit bouge : c'est exactement un *lakehouse* — batch pour le socle, streaming
pour le frais.
"""
import datetime as dt
import json
import sys
import threading

from delta.tables import DeltaTable
from pyspark.sql import SparkSession, functions as F
from pyspark.sql.window import Window

RAW_PATH = "s3a://raw/stock-events/"
LIVE_PATH = "s3a://staging/stock-live/"
CHECKPOINT_PATH = "s3a://staging/_checkpoints/stock-stream-current/"
CURATED_STOCK = "s3a://curated/postgres/stock/"
CURATED_WAREHOUSES = "s3a://curated/postgres/warehouses/"
CONSUMPTION_PATH = "s3a://consumption/inventory-current/"
ALERTS_PATH = "s3a://consumption/overview/stock-alerts.json"

# Nombre d'alertes publiées dans le relevé. Les totaux, eux, sont toujours
# exacts : seule la liste affichable est bornée.
ALERTS_LIMIT = 50
# Produits « bientôt en rupture » repris dans les chiffres du jour (comme le batch).
TOP_RUPTURES = 10

# Retard accepté pour un mouvement. 10 minutes : largement au-dessus du relais
# (1 s) et d'un redémarrage de broker, assez bas pour que l'état du flux reste
# petit.
WATERMARK = "10 minutes"

spark = (
    SparkSession.builder.appName("market-stock-stream-current")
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

CLES = ["warehouse_id", "product_id"]

# Schéma de la table d'état `staging/stock-live/`. Déclaré ici pour que la table
# créée vide (premier passage sans aucun mouvement) ait exactement les colonnes
# que le MERGE attend ensuite.
LIVE_SCHEMA = (
    "warehouse_id INT, product_id INT, quantity INT, reserved INT, available INT, "
    "movement_type STRING, occurred_at TIMESTAMP, event_id STRING, kafka_offset BIGINT"
)


def dernier_etat(lot):
    """Un seul état par couple (entrepôt, produit) : le plus récent du lot.

    Deux mouvements du même produit peuvent arriver dans le même micro-lot. On
    départage sur `occurred_at` puis sur l'offset Kafka, qui tranche quand deux
    mouvements d'une même transaction partagent l'horodatage.
    """
    rang = Window.partitionBy(*CLES).orderBy(
        F.col("occurred_at").desc(), F.col("kafka_offset").desc()
    )
    return (
        lot.withColumn("rang", F.row_number().over(rang))
        .filter(F.col("rang") == 1)
        .drop("rang")
    )


def publier_remplissage():
    """Recalcule le taux de remplissage et l'écrit dans `consumption`."""
    if not DeltaTable.isDeltaTable(spark, CURATED_STOCK):
        raise RuntimeError(
            f"{CURATED_STOCK} absent : lancez d'abord `python market.py lake-run` "
            "(le flux complète la photo batch, il ne la remplace pas)."
        )

    socle = spark.read.format("delta").load(CURATED_STOCK).select(
        "warehouse_id", "product_id",
        F.col("quantity").alias("quantity_batch"),
        F.col("available").alias("available_batch"),
        # `safety_stock` n'est pas dans l'événement (il ne bouge pas à chaque
        # mouvement) : il vient de la photo batch.
        "safety_stock",
    )
    frais = spark.read.format("delta").load(LIVE_PATH).select(
        "warehouse_id", "product_id",
        F.col("quantity").alias("quantity_live"),
        F.col("available").alias("available_live"),
        "occurred_at",
    )

    # `full_outer` : un produit créé après l'export batch n'existe que dans le
    # flux, un produit qui n'a pas bougé n'existe que dans la photo.
    courant = socle.join(frais, CLES, "full_outer").select(
        *CLES,
        F.coalesce("quantity_live", "quantity_batch").alias("quantity"),
        F.coalesce("available_live", "available_batch").alias("available"),
        F.coalesce("safety_stock", F.lit(0)).alias("safety_stock"),
        "occurred_at",
    )

    par_entrepot = courant.groupBy("warehouse_id").agg(
        F.sum("quantity").alias("stock"),
        # Date du mouvement le plus récent connu pour cet entrepôt : c'est la
        # fraîcheur réelle du chiffre affiché.
        F.max("occurred_at").alias("last_event_at"),
    )

    entrepots = spark.read.format("delta").load(CURATED_WAREHOUSES).filter(F.col("is_active"))
    remplissage = (
        entrepots.join(par_entrepot, "warehouse_id", "left")
        .fillna({"stock": 0})
        .withColumn("capacity", F.col("capacity_units"))
        .withColumn(
            "fill_rate_pct",
            F.when(F.col("capacity") > 0, F.round(100.0 * F.col("stock") / F.col("capacity"), 1)),
        )
        # Seuil propre à chaque entrepôt (`alert_threshold_pct`), comme la vue
        # SQL `inventory.v_warehouse_fill` : les deux chiffres doivent coïncider.
        .withColumn(
            "is_over_capacity_threshold",
            F.col("fill_rate_pct") > F.col("alert_threshold_pct"),
        )
        .withColumn("published_at", F.current_timestamp())
        .select(
            "warehouse_id", "code", "stock", "capacity", "alert_threshold_pct",
            "fill_rate_pct", "is_over_capacity_threshold", "last_event_at", "published_at",
        )
    )

    # Un seul fichier : l'API lit tous les .parquet du préfixe, un instantané
    # éclaté en dizaines de fichiers la ralentirait pour rien.
    remplissage.coalesce(1).write.mode("overwrite").parquet(CONSUMPTION_PATH)
    remplissage.orderBy("warehouse_id").show(truncate=False)
    publier_alertes(courant, remplissage)


def publier_alertes(courant, remplissage):
    """Cas d'usage du volet 4 : les alertes « rupture » et « entrepôt saturé ».

    Calculées sur l'état courant (flux + socle batch), donc elles tiennent
    compte du dernier mouvement reçu. Deux niveaux :

    - `OUT_OF_STOCK` (critique) : plus rien de disponible pour ce produit, tous
      entrepôts confondus — la vente est déjà impossible ;
    - `NEAR_STOCKOUT` : disponible au-dessous du stock de sécurité, donc la
      rupture est proche.

    Attention à la maille : ces deux règles sont calculées **par produit, tous
    entrepôts confondus** (`SUM(available) <= SUM(safety_stock)`), parce que
    c'est la question du dashboard — « ce produit risque-t-il de manquer ? ».
    `GET /v1/inventory/low-stock` de l'API Stock répond à une autre question,
    **par ligne de stock** (`available <= safety_stock` dans UN entrepôt) : ses
    chiffres sont donc plus élevés, et c'est normal.
    - `WAREHOUSE_SATURATED` : taux de remplissage au-dessus du seuil de
      l'entrepôt (exigence de l'onglet Logistique).
    """
    par_produit = courant.groupBy("product_id").agg(
        F.sum("available").alias("available"),
        F.sum("safety_stock").alias("safety_stock"),
        F.max("occurred_at").alias("last_event_at"),
    )

    ruptures = (
        par_produit.filter(F.col("available") <= 0)
        .withColumn("kind", F.lit("OUT_OF_STOCK"))
        .withColumn("severity", F.lit("CRITIQUE"))
    )
    proches = (
        par_produit.filter(
            (F.col("available") > 0) & (F.col("available") <= F.col("safety_stock"))
        )
        .withColumn("kind", F.lit("NEAR_STOCKOUT"))
        .withColumn("severity", F.lit("ALERTE"))
    )
    produits = ruptures.unionByName(proches).select(
        "kind", "severity", "product_id",
        F.lit(None).cast("int").alias("warehouse_id"),
        F.lit(None).cast("string").alias("code"),
        "available", F.col("safety_stock").alias("threshold"),
        F.lit(None).cast("double").alias("fill_rate_pct"),
        "last_event_at",
    )

    satures = (
        remplissage.filter(F.col("is_over_capacity_threshold"))
        .select(
            F.lit("WAREHOUSE_SATURATED").alias("kind"),
            F.lit("ALERTE").alias("severity"),
            F.lit(None).cast("int").alias("product_id"),
            "warehouse_id", "code",
            F.lit(None).cast("bigint").alias("available"),
            F.col("alert_threshold_pct").cast("bigint").alias("threshold"),
            "fill_rate_pct", "last_event_at",
        )
    )

    alertes = produits.unionByName(satures)
    totaux = {
        "out_of_stock": ruptures.count(),
        "near_stockout": proches.count(),
        "warehouses_saturated": satures.count(),
    }

    # Les plus graves d'abord, puis le plus petit disponible : c'est l'ordre
    # d'affichage. La liste est bornée — un dashboard n'affiche pas 300 lignes,
    # et les totaux restent exacts.
    liste = [
        {cle: (valeur.isoformat() if hasattr(valeur, "isoformat") else valeur)
         for cle, valeur in ligne.asDict().items()}
        for ligne in alertes.withColumn(
            "rang", F.when(F.col("severity") == "CRITIQUE", 0).otherwise(1)
        ).orderBy("rang", F.col("available").asc_nulls_last())
        .drop("rang").limit(ALERTS_LIMIT).collect()
    ]

    # Bloc « Chiffres du jour » de la Vue d'ensemble : taux de rupture et
    # entrepôts saturés, avec EXACTEMENT les définitions du batch
    # (`overview_summary.py`), mais sur l'état courant (socle + flux). Publiés
    # dans le même objet que les alertes : les deux chiffres ne peuvent donc
    # jamais se contredire à l'écran.
    produits_suivis = par_produit.count()
    prochaines = (
        proches.orderBy(F.col("available").asc(), F.col("product_id").asc())
        .limit(TOP_RUPTURES)
        .select(
            F.col("product_id").cast("int").alias("product_id"),
            F.col("available").cast("int").alias("available"),
            F.col("safety_stock").cast("int").alias("safety_stock"),
        )
        .collect()
    )
    codes_satures = sorted(l["code"] for l in satures.select("code").collect())

    releve = {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "counts": totaux,
        "truncated": sum(totaux.values()) > ALERTS_LIMIT,
        "alerts": liste,
        "stock": {
            "products_tracked": produits_suivis,
            "out_of_stock": totaux["out_of_stock"],
            "near_stockout": totaux["near_stockout"],
            "stockout_rate_pct": (round(100.0 * totaux["out_of_stock"] / produits_suivis, 2)
                                  if produits_suivis else None),
            "next_stockouts": [l.asDict() for l in prochaines],
        },
        "warehouses": {
            "total": remplissage.count(),
            "saturated": totaux["warehouses_saturated"],
            "saturated_codes": codes_satures,
        },
    }
    ecrire_json(ALERTS_PATH, releve)
    print(f"Alertes publiées dans {ALERTS_PATH} : {totaux}", flush=True)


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
    """Écrit UN objet JSON (et non un dossier de part-files).

    L'API lit un objet nommé : un `write.json()` de Spark produirait un dossier
    `_SUCCESS` + `part-00000…`, que le BFF ne saurait pas nommer. On passe donc
    par le système de fichiers Hadoop, qui écrit l'objet en une fois (pas
    d'instantané à moitié écrit visible par l'API).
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


# Un relancement sans nouveau message ne déclenche aucun micro-lot : on le
# retient pour republier quand même l'instantané à la fin (idempotent).
lots_traites = 0

# Mode continu : republication de l'instantané quand aucun lot n'arrive.
BATTEMENT_S = 60


def _traiter_lot(lot, batch_id):
    global lots_traites
    lots_traites += 1
    nouveaux = dernier_etat(lot).select(
        F.col("warehouse_key").alias("warehouse_id"),
        "product_id", "quantity", "reserved", "available",
        "movement_type", "occurred_at", "event_id", "kafka_offset",
    )

    if DeltaTable.isDeltaTable(spark, LIVE_PATH):
        (
            DeltaTable.forPath(spark, LIVE_PATH)
            .alias("etat")
            .merge(
                nouveaux.alias("mouvement"),
                "etat.warehouse_id = mouvement.warehouse_id "
                "AND etat.product_id = mouvement.product_id",
            )
            # Condition de garde : un mouvement rejoué ou arrivé en retard ne
            # peut pas écraser un état plus récent. Le MERGE est donc idempotent.
            .whenMatchedUpdateAll(
                condition="mouvement.occurred_at > etat.occurred_at "
                "OR (mouvement.occurred_at = etat.occurred_at "
                "AND mouvement.kafka_offset > etat.kafka_offset)"
            )
            .whenNotMatchedInsertAll()
            .execute()
        )
    else:
        nouveaux.write.format("delta").mode("errorifexists").save(LIVE_PATH)

    suivis = spark.read.format("delta").load(LIVE_PATH).count()
    print(f"Lot {batch_id} | {lot.count()} mouvement(s) retenu(s), "
          f"{suivis} couple(s) produit/entrepôt suivis en direct", flush=True)
    publier_remplissage()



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

    mouvements = (
        spark.readStream.format("delta").load(RAW_PATH)
        .filter((F.col("event_type") == "stock_changed") & F.col("occurred_at").isNotNull())
        # Watermark AVANT la déduplication : c'est lui qui borne l'état retenu
        # pour reconnaître un `event_id` déjà vu.
        .withWatermark("occurred_at", WATERMARK)
        .dropDuplicatesWithinWatermark(["event_id"])
    )

    ecriture = (
        mouvements.writeStream.foreachBatch(traiter_lot)
        .option("checkpointLocation", CHECKPOINT_PATH)
    )
    query = (
        ecriture.trigger(processingTime="5 seconds").start()
        if len(sys.argv) > 1 and sys.argv[1] == "continu"
        else ecriture.trigger(availableNow=True).start()
    )

    # Aucun micro-lot : soit la zone `raw` est vide, soit le checkpoint dit que
    # tout a déjà été lu. Dans les deux cas on republie l'instantané, pour que
    # la commande laisse toujours l'onglet Logistique servi (et jamais en 503).
    def sans_nouveau_lot() -> None:
        """Aucun micro-lot depuis le dernier passage : on republie quand même."""
        if not DeltaTable.isDeltaTable(spark, LIVE_PATH):
            print("Aucun mouvement traité : publication du socle batch seul.", flush=True)
            spark.createDataFrame([], LIVE_SCHEMA).write.format("delta").save(LIVE_PATH)
        else:
            print("Aucun nouveau mouvement (checkpoint à jour) : instantané republié.", flush=True)
        publier_remplissage()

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
                    if premier or not redater(ALERTS_PATH):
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
