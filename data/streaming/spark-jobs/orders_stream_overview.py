"""Commandes par heure, en continu : `raw` -> `staging` -> `consumption` (volet 4).

Deuxième maillon du flux de la Vue d'ensemble. Il lit les événements déposés
dans la zone `raw` par `orders_kafka_to_raw.py`, tient le registre dédoublonné
des commandes créées, et publie le relevé horaire que sert l'onglet Vue
d'ensemble (`GET /v1/dashboard/overview/orders`).

Les trois exigences du volet 4 démontrées ici :

- **watermark** sur `occurred_at` (heure de la commande en base, pas de la
  publication) : l'état retenu est borné ; un événement qui arrive plus de
  WATERMARK en retard est ignoré plutôt que de corriger un passé déjà publié.
- **déduplication sur `event_id`** : la publication par outbox est « au moins
  une fois » (ADR-006). `dropDuplicatesWithinWatermark` écarte un message
  rejoué en ne gardant qu'un état borné par le watermark.
- **checkpoint** : relancé après un arrêt brutal, le job reprend à l'endroit
  exact de la zone `raw` où il s'était arrêté — ni perte, ni double comptage.

Pourquoi un REGISTRE de commandes plutôt qu'un compteur par fenêtre ? Parce
qu'additionner des compteurs n'est pas rejouable : un lot relu ajouterait ses
commandes une deuxième fois. Ici, chaque commande est insérée une seule fois
dans `staging/orders-live/` (MERGE en insertion seule, clé `order_id`), puis le
relevé horaire est **recalculé** depuis ce registre. Rejouer tout le topic ne
change donc aucun chiffre — c'est la démonstration demandée par le sujet
(« exactly-once, ou niveau justifié » : livraison au moins une fois + écritures
idempotentes, ADR-012).

Dernier étage : les chiffres sont **rapprochés de PostgreSQL** par JDBC, heure
par heure. Un écart sur une heure révolue arrête le job : le dashboard ne doit
jamais afficher un compte que la base démentirait.

Chiffres du jour (commandes payées, CA, panier moyen, unités)
--------------------------------------------------------------
Le même job tient un second registre, `staging/orders-paid-live/`, des
`order_paid` (c'est le paiement, pas la création, qui fait le chiffre
d'affaires — même définition que le batch `gross-sales-daily`). Le relevé
`consumption/overview/orders-daily-live.json` est l'UNION, dédoublonnée sur
`order_id`, de deux sources :

- le **socle batch** `consumption/postgres/gross-sales-lines/` : les commandes
  payées connues au dernier `lake-run`, dont celles du jeu de données généré,
  qui sont écrites en base sans jamais passer par Kafka ;
- le **flux** : chaque `order_paid` reçu depuis.

Une commande présente dans les deux n'est comptée qu'une fois : relancer le
batch ou rejouer le topic ne change aucun chiffre. Le relevé est ensuite
rapproché de PostgreSQL **jour par jour** (même requête que le batch). Un
écart est publié avec le relevé et affiché, sans arrêter le job : contrairement
au relevé horaire, il peut venir d'un socle batch périmé (`lake-run` à
relancer), et la démonstration doit continuer.
"""
import datetime as dt
import json
import os
import sys
import threading
import time
from zoneinfo import ZoneInfo

from delta.tables import DeltaTable
from pyspark.sql import SparkSession, functions as F
from pyspark.sql.window import Window

RAW_PATH = "s3a://raw/order-events/"
LIVE_PATH = "s3a://staging/orders-live/"
CHECKPOINT_PATH = "s3a://staging/_checkpoints/orders-stream-overview/"
HOURLY_PATH = "s3a://consumption/overview/orders-hourly/"
HOURLY_JSON = "s3a://consumption/overview/orders-hourly.json"
PAID_PATH = "s3a://staging/orders-paid-live/"
DAILY_JSON = "s3a://consumption/overview/orders-daily-live.json"
# Socle batch des ventes, à la maille ligne de commande (python market.py lake-run).
SOCLE_LINES = "s3a://consumption/postgres/gross-sales-lines/"
# Définition SQL des ventes du batch, montée en lecture seule dans le conteneur :
# le rapprochement utilise LA MÊME requête, pas une copie qui pourrait dériver.
GROSS_SQL = "/sql/gross_sales_postgres.sql"
# Jours rapprochés avec PostgreSQL : la semaine écoulée suffit à l'écran.
JOURS_RAPPROCHES = 7
# Mode continu : cadence des rapprochements avec PostgreSQL. Ils lisent la base
# et tout le registre : les faire à chaque minute retardait les micro-lots.
RAPPROCHEMENT_S = 300
PARIS = "Europe/Paris"
CONTINU = len(sys.argv) > 1 and sys.argv[1] == "continu"

# Retard accepté pour un événement de commande. 10 minutes : largement au-dessus
# du relais d'outbox (1 s) et d'un redémarrage de broker, assez bas pour que
# l'état du flux reste petit. Même valeur que le flux logistique (ADR-012).
WATERMARK = "10 minutes"

# Schéma du registre. Déclaré ici pour que la table créée vide (premier passage
# sans aucune commande) ait exactement les colonnes que le MERGE attend.
LIVE_SCHEMA = (
    "order_id BIGINT, order_ref STRING, occurred_at TIMESTAMP, total_cents BIGINT, "
    "item_count INT, total_quantity INT, event_id STRING, kafka_offset BIGINT"
)
PAID_SCHEMA = (
    "order_id BIGINT, order_ref STRING, occurred_at TIMESTAMP, total_cents BIGINT, "
    "event_id STRING, kafka_offset BIGINT"
)

spark = (
    SparkSession.builder.appName("market-orders-stream-overview")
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


def premiere_occurrence(lot):
    """Une seule ligne par commande dans ce micro-lot.

    `order_created` n'est publié qu'une fois par commande, mais un message peut
    être livré deux fois : on garde l'événement le plus ancien, puis le plus
    petit offset Kafka pour trancher à horodatage égal.
    """
    rang = Window.partitionBy("order_id").orderBy(
        F.col("occurred_at").asc(), F.col("kafka_offset").asc()
    )
    return (
        lot.withColumn("rang", F.row_number().over(rang))
        .filter(F.col("rang") == 1)
        .drop("rang")
    )


def releve_horaire():
    """Recalcule le relevé horaire depuis le registre dédoublonné."""
    registre = spark.read.format("delta").load(LIVE_PATH)
    return (
        registre.groupBy(F.window("occurred_at", "1 hour").alias("heure"))
        .agg(
            F.count("*").alias("order_count"),
            F.sum("total_cents").alias("revenue_cents"),
            F.sum("total_quantity").alias("units"),
        )
        .select(
            F.col("heure.start").alias("window_start_utc"),
            F.col("heure.end").alias("window_end_utc"),
            "order_count",
            F.coalesce("revenue_cents", F.lit(0)).alias("revenue_cents"),
            F.coalesce("units", F.lit(0)).alias("units"),
            # Panier moyen en centimes, entier : les montants ne deviennent
            # jamais des flottants dans le lac.
            (F.coalesce("revenue_cents", F.lit(0)) / F.col("order_count"))
            .cast("bigint").alias("avg_basket_cents"),
        )
        .orderBy("window_start_utc")
    )


def publier_horaire():
    """Écrit la table horaire et l'instantané JSON lu par le dashboard."""
    horaire = releve_horaire().cache()

    # La table est RECALCULÉE à chaque passage : écrire en `overwrite` est donc
    # idempotent, et Delta garde l'historique des versions (time-travel).
    horaire.write.format("delta").mode("overwrite").option(
        "overwriteSchema", "true"
    ).save(HOURLY_PATH)

    # L'instantané ne porte que ce que sert le contrat
    # (contracts/openapi/dashboard.v1.yaml, getOverviewOrders) : une heure UTC
    # et un nombre de commandes. Le BFF le remet à l'heure de Paris.
    lignes = [
        {
            "hour_start": ligne["window_start_utc"].strftime("%Y-%m-%dT%H:%M:%SZ"),
            "order_count": ligne["order_count"],
        }
        for ligne in horaire.collect()
    ]
    ecrire_json(HOURLY_JSON, lignes)
    print(f"Relevé horaire publié dans {HOURLY_JSON} : {len(lignes)} heure(s), "
          f"{sum(l['order_count'] for l in lignes)} commande(s)", flush=True)
    if CONTINU:
        # En continu, chaque job Spark de plus retarde le prochain micro-lot.
        horaire.unpersist()
        return
    horaire.select(
        F.from_utc_timestamp("window_start_utc", "Europe/Paris").alias("heure_paris"),
        "order_count",
        (F.col("revenue_cents") / 100).alias("ca_eur"),
        (F.col("avg_basket_cents") / 100).alias("panier_moyen_eur"),
    ).show(30, truncate=False)
    horaire.unpersist()


# Dernier rapprochement jour par jour avec PostgreSQL, publié avec le relevé.
rapprochement_jours: dict | None = None


def merge_insertion_seule(chemin: str, nouvelles, schema: str) -> None:
    """Insère les commandes inconnues du registre, sans jamais en réécrire une.

    Rejouer un lot ne peut donc pas compter une commande deux fois : c'est ce
    qui rend le relevé rejouable (exactly-once « par l'écriture », ADR-013).
    """
    if DeltaTable.isDeltaTable(spark, chemin):
        (
            DeltaTable.forPath(spark, chemin).alias("registre")
            .merge(nouvelles.alias("commande"), "registre.order_id = commande.order_id")
            .whenNotMatchedInsertAll()
            .execute()
        )
    else:
        spark.createDataFrame([], schema).write.format("delta").save(chemin)
        merge_insertion_seule(chemin, nouvelles, schema)


def amorcer_paiements() -> None:
    """Premier passage : le registre des paiements est rempli depuis `raw`.

    Les `order_paid` déjà lus par ce job avant que le registre existe sont
    derrière son checkpoint : sans cet amorçage, ils manqueraient. L'insertion
    seule rend l'opération sans effet si elle est rejouée.
    """
    if DeltaTable.isDeltaTable(spark, PAID_PATH):
        return
    paiements = spark.read.format("delta").load(RAW_PATH).filter(
        (F.col("event_type") == "order_paid")
        & F.col("occurred_at").isNotNull() & F.col("order_id").isNotNull()
    )
    merge_insertion_seule(PAID_PATH, premiere_occurrence(paiements).select(
        "order_id", "order_ref", "occurred_at", "total_cents", "event_id", "kafka_offset",
    ), PAID_SCHEMA)
    print(f"Registre des paiements amorcé depuis {RAW_PATH} : "
          f"{spark.read.format('delta').load(PAID_PATH).count()} commande(s) payée(s)",
          flush=True)


def ventes_par_commande():
    """Une ligne par commande payée : socle batch ∪ flux, dédoublonnés.

    Colonnes : order_id, day (jour de Paris), revenue_cents, units, source.
    """
    creations = spark.read.format("delta").load(LIVE_PATH).select(
        "order_id", F.col("total_quantity").alias("units"))
    flux = (
        spark.read.format("delta").load(PAID_PATH)
        .join(F.broadcast(creations), "order_id", "left")
        .select(
            "order_id",
            F.to_date(F.from_utc_timestamp("occurred_at", PARIS)).alias("day"),
            F.col("total_cents").alias("revenue_cents"),
            F.coalesce("units", F.lit(0)).cast("long").alias("units"),
            F.lit("flux").alias("source"),
        )
    )
    socle_date, socle = socle_par_commande()
    if socle is None:
        return flux, None
    # Le flux fait foi pour une commande qu'il connaît : il est plus récent.
    # Diffusion (broadcast) : le flux compte quelques dizaines de commandes, le
    # socle plus de cent mille — on envoie les premières, on ne brasse pas le second.
    socle = socle.join(F.broadcast(flux.select("order_id")), "order_id", "left_anti")
    return flux.unionByName(socle), socle_date


# Le socle ne change qu'à un `lake-run` : agrégé une fois par version Delta et
# gardé en mémoire, au lieu de réagréger ~120 000 commandes à chaque micro-lot.
_socle: tuple = (None, None, None)
# Le rapprochement (fil principal) et un micro-lot peuvent le demander en même
# temps : un seul des deux le charge.
_VERROU_SOCLE = threading.Lock()


def socle_par_commande():
    """(date du socle, une ligne par commande payée du socle) ou (None, None)."""
    with _VERROU_SOCLE:
        return _socle_par_commande()


def _socle_par_commande():
    global _socle
    if not DeltaTable.isDeltaTable(spark, SOCLE_LINES):
        return None, None
    derniere = DeltaTable.forPath(spark, SOCLE_LINES).history(1).first()
    if _socle[0] != derniere["version"]:
        if _socle[2] is not None:
            _socle[2].unpersist()
        agrege = (
            spark.read.format("delta").option("versionAsOf", derniere["version"])
            .load(SOCLE_LINES)
            .groupBy("order_id", F.col("sales_date").alias("day"))
            .agg(F.sum("line_total_cents").alias("revenue_cents"),
                 F.sum("quantity").cast("long").alias("units"))
            .withColumn("source", F.lit("socle"))
            .cache()
        )
        print(f"Socle batch des ventes chargé (version {derniere['version']}) : "
              f"{agrege.count()} commande(s) payée(s)", flush=True)
        _socle = (derniere["version"], derniere["timestamp"], agrege)
    return _socle[1], _socle[2]


def redater_journalier() -> bool:
    """Battement : redate le relevé journalier sans le recalculer.

    Sans nouveau lot, les chiffres n'ont pas bougé ; seule la date dit « le job
    tourne ». La recalculer prendrait des dizaines de secondes de verrou.
    Renvoie False si aucun relevé n'existe encore (il faut alors le calculer).
    """
    jvm = spark.sparkContext._jvm
    path = jvm.org.apache.hadoop.fs.Path(DAILY_JSON)
    filesystem = path.getFileSystem(spark.sparkContext._jsc.hadoopConfiguration())
    if not filesystem.exists(path):
        return False
    flux = filesystem.open(path)
    try:
        octets = jvm.org.apache.commons.io.IOUtils.toByteArray(flux)
    finally:
        flux.close()
    releve = json.loads(bytes(octets).decode("utf-8"))
    releve["generated_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    ecrire_json(DAILY_JSON, releve)
    return True


def publier_journalier() -> None:
    """Relevé des ventes par jour, lu par `GET /v1/dashboard/summary`."""
    if not DeltaTable.isDeltaTable(spark, PAID_PATH):
        return
    commandes, socle_date = ventes_par_commande()
    jours = (
        commandes.groupBy("day")
        .agg(
            F.count("*").alias("orders"),
            F.sum("revenue_cents").alias("revenue_cents"),
            F.sum("units").alias("units_sold"),
            F.sum(F.when(F.col("source") == "flux", 1).otherwise(0)).alias("orders_from_stream"),
        )
        .orderBy("day")
        .collect()
    )
    debut_flux = spark.read.format("delta").load(PAID_PATH).agg(F.min("occurred_at")).first()[0]
    releve = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "timezone": PARIS,
        "stream_since": debut_flux.strftime("%Y-%m-%dT%H:%M:%SZ") if debut_flux else None,
        "batch_base_at": socle_date.strftime("%Y-%m-%dT%H:%M:%SZ") if socle_date else None,
        "days": [
            {
                "day": ligne["day"].isoformat(),
                "orders": ligne["orders"],
                "revenue_cents": ligne["revenue_cents"],
                "units_sold": ligne["units_sold"],
                # Arrondi ICI, une seule fois : deux écrans ne doivent pas
                # pouvoir arrondir le panier moyen différemment.
                "average_basket_cents": (round(ligne["revenue_cents"] / ligne["orders"])
                                         if ligne["orders"] else None),
                "orders_from_stream": ligne["orders_from_stream"],
            }
            for ligne in jours
        ],
        "reconciliation": rapprochement_jours,
    }
    ecrire_json(DAILY_JSON, releve)
    aujourd_hui = dt.datetime.now(ZoneInfo(PARIS)).date().isoformat()
    jour = next((j for j in releve["days"] if j["day"] == aujourd_hui), None)
    print(f"Chiffres du jour publiés dans {DAILY_JSON} : "
          + (f"{jour['orders']} commande(s) payée(s) le {aujourd_hui} "
             f"({jour['orders_from_stream']} vue(s) par le flux), "
             f"CA {jour['revenue_cents'] / 100:.2f} €" if jour else
             f"aucune vente le {aujourd_hui}")
          + ("" if socle_date else " — socle batch absent : lancez python market.py lake-run"),
          flush=True)


def rapprocher_jours() -> None:
    """Rapproche les ventes par jour de PostgreSQL, puis republie le relevé.

    Même requête que le batch (`gross_sales_postgres.sql`). Les `JOURS_RAPPROCHES`
    derniers jours révolus doivent coïncider exactement (commandes, CA, unités) ;
    le jour en cours est comparé pour information, une commande pouvant être en
    base sans être encore dans le topic. Le résultat est publié, pas levé.
    """
    global rapprochement_jours
    mot_de_passe = os.environ.get("PG_SVC_BATCH_PASSWORD")
    if not mot_de_passe or not os.path.exists(GROSS_SQL) or not DeltaTable.isDeltaTable(spark, PAID_PATH):
        return
    with open(GROSS_SQL, encoding="utf-8") as fichier:
        requete = fichier.read().strip().rstrip(";")
    attendu = (
        spark.read.format("jdbc")
        .option("url", f"jdbc:postgresql://postgres:5432/{os.environ.get('POSTGRES_DB', 'market')}")
        .option("driver", "org.postgresql.Driver")
        .option("user", "svc_batch")
        .option("password", mot_de_passe)
        .option("dbtable", f"(SELECT * FROM ({requete}) AS ventes "
                           f"WHERE sales_date >= CURRENT_DATE - {JOURS_RAPPROCHES}) AS attendu")
        .load()
        .select(
            F.col("sales_date").alias("day"),
            F.col("gross_transactions").cast("long").alias("orders"),
            F.col("gross_sales_cents").cast("long").alias("revenue_cents"),
            F.col("gross_units_sold").cast("long").alias("units_sold"),
        )
    )
    commandes, _ = ventes_par_commande()
    obtenu = commandes.groupBy("day").agg(
        F.count("*").cast("long").alias("orders"),
        F.sum("revenue_cents").cast("long").alias("revenue_cents"),
        F.sum("units").cast("long").alias("units_sold"),
    )
    # Jointure complète : un jour vendu d'un seul côté est un écart, dans les
    # deux sens. Le côté lac est borné à la même fenêtre que la requête SQL.
    debut = dt.datetime.now(ZoneInfo(PARIS)).date() - dt.timedelta(days=JOURS_RAPPROCHES)
    comparaison = (
        attendu.alias("pg")
        .join(obtenu.filter(F.col("day") >= F.lit(debut)).alias("lac"), "day", "full_outer")
        .select(
            "day",
            F.coalesce("pg.orders", F.lit(0)).alias("pg_orders"),
            F.coalesce("lac.orders", F.lit(0)).alias("orders"),
            F.coalesce("pg.revenue_cents", F.lit(0)).alias("pg_revenue_cents"),
            F.coalesce("lac.revenue_cents", F.lit(0)).alias("revenue_cents"),
            F.coalesce("pg.units_sold", F.lit(0)).alias("pg_units_sold"),
            F.coalesce("lac.units_sold", F.lit(0)).alias("units_sold"),
        )
        .orderBy("day")
        .collect()
    )
    aujourd_hui = dt.datetime.now(ZoneInfo(PARIS)).date()
    ecarts, en_cours = [], None
    for ligne in comparaison:
        egal = (ligne["orders"] == ligne["pg_orders"]
                and ligne["revenue_cents"] == ligne["pg_revenue_cents"]
                and ligne["units_sold"] == ligne["pg_units_sold"])
        detail = {"day": ligne["day"].isoformat(), "orders": ligne["orders"],
                  "postgres_orders": ligne["pg_orders"],
                  "revenue_cents": ligne["revenue_cents"],
                  "postgres_revenue_cents": ligne["pg_revenue_cents"]}
        if ligne["day"] == aujourd_hui:
            en_cours = {**detail, "matches": egal}
        elif not egal:
            ecarts.append(detail)
    rapprochement_jours = {
        "checked_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "days_checked": len(comparaison),
        "closed_days_match": not ecarts,
        "mismatches": ecarts,
        "current_day": en_cours,
    }
    if ecarts:
        print(f"⚠ Ventes par jour : {len(ecarts)} jour(s) révolu(s) en écart avec "
              f"PostgreSQL {ecarts} — socle batch périmé ? python market.py lake-run",
              flush=True)
    else:
        print(f"Ventes par jour : {len(comparaison) - (1 if en_cours else 0)} jour(s) "
              "révolu(s) identiques à PostgreSQL (commandes, CA, unités)", flush=True)
    if en_cours:
        print(f"  jour en cours ({en_cours['day']}) : lac {en_cours['orders']} commande(s), "
              f"PostgreSQL {en_cours['postgres_orders']} — informatif", flush=True)
    # Le calcul ci-dessus se fait HORS verrou (lectures seules) : seule la
    # publication attend son tour, pour ne jamais retarder un micro-lot.
    with VERROU:
        publier_journalier()


def ecrire_json(chemin: str, contenu) -> None:
    """Écrit UN objet JSON (et non un dossier de part-files).

    L'API lit un objet nommé : un `write.json()` de Spark produirait un dossier
    `_SUCCESS` + `part-00000…`, que le BFF ne saurait pas nommer. On passe donc
    par le système de fichiers Hadoop, qui remplace l'objet en une fois — l'API
    ne voit jamais un instantané à moitié écrit.
    """
    jvm = spark.sparkContext._jvm
    path = jvm.org.apache.hadoop.fs.Path(chemin)
    filesystem = path.getFileSystem(spark.sparkContext._jsc.hadoopConfiguration())
    flux = filesystem.create(path, True)
    try:
        flux.write(bytearray(json.dumps(contenu, ensure_ascii=False).encode("utf-8")))
    finally:
        flux.close()


def rapprocher_postgresql() -> None:
    """Compare le relevé du flux au même compte lu dans PostgreSQL.

    Les deux bornes de l'intervalle comparé ne sont pas symétriques, et c'est
    voulu :

    - **en bas, la première commande vue par le flux, à l'instant près.** Les
      commandes antérieures (celles du jeu de démonstration, chargées avant que
      Kafka ne tourne) ne sont jamais passées par le topic : les inclure ferait
      échouer le rapprochement pour une raison qui n'est pas une anomalie. Le
      flux, lui, voit tout ce qui est créé après ce point — l'outbox est écrite
      dans la transaction de la commande (ADR-006).
    - **en haut, l'heure entière.** `occurred_at` vient d'un JSON, donc à la
      milliseconde, tandis que `created_at` est à la microseconde en base :
      comparer à la milliseconde près perdrait la dernière commande du côté
      PostgreSQL.

    L'HEURE EN COURS est affichée pour information seulement : une commande
    créée pendant que Spark lisait Kafka est déjà en base sans être encore dans
    le topic (le relais publie à la seconde). Un écart sur une heure RÉVOLUE,
    lui, est une vraie anomalie et arrête le job.
    """
    mot_de_passe = os.environ.get("PG_SVC_BATCH_PASSWORD")
    if not mot_de_passe:
        print("PG_SVC_BATCH_PASSWORD absent : rapprochement PostgreSQL ignoré.", flush=True)
        return

    bornes = spark.read.format("delta").load(LIVE_PATH).agg(
        F.min("occurred_at").alias("debut"), F.max("occurred_at").alias("fin")
    ).first()
    if bornes is None or bornes["debut"] is None:
        print("Registre vide : rien à rapprocher.", flush=True)
        return

    debut = bornes["debut"]
    fin = bornes["fin"].replace(minute=0, second=0, microsecond=0)
    requete = f"""
        (SELECT date_trunc('hour', created_at AT TIME ZONE 'UTC') AS window_start_utc,
                COUNT(*) AS order_count
           FROM orders.orders
          WHERE created_at >= TIMESTAMPTZ '{debut:%Y-%m-%d %H:%M:%S.%f}+00'
            AND created_at <  TIMESTAMPTZ '{fin:%Y-%m-%d %H:%M:%S}+00' + INTERVAL '1 hour'
          GROUP BY 1) AS attendu
    """
    attendu = (
        spark.read.format("jdbc")
        .option("url", f"jdbc:postgresql://postgres:5432/{os.environ.get('POSTGRES_DB', 'market')}")
        .option("driver", "org.postgresql.Driver")
        .option("user", "svc_batch")
        .option("password", mot_de_passe)
        .option("dbtable", requete)
        .load()
        .select("window_start_utc", F.col("order_count").cast("long").alias("order_count"))
    )
    obtenu = releve_horaire().select(
        "window_start_utc", F.col("order_count").cast("long").alias("order_count")
    )

    print(f"Rapprochement PostgreSQL : commandes créées depuis "
          f"{debut:%Y-%m-%d %H:%M:%S} UTC (première vue par le flux) "
          f"jusqu'à l'heure {fin:%H:%M} incluse", flush=True)

    # L'heure en cours : les deux comptes côte à côte, sans jugement.
    def compte(table):
        ligne = table.filter(F.col("window_start_utc") == F.lit(fin)).first()
        return ligne["order_count"] if ligne else 0

    print(f"  heure en cours ({fin:%H:%M} UTC) : flux {compte(obtenu)} commande(s), "
          f"PostgreSQL {compte(attendu)} — informatif, une commande peut être plus "
          f"récente que le topic.", flush=True)

    # Comparaison dans les deux sens sur les heures révolues : une heure en trop
    # compte autant qu'une heure manquante.
    revolu = F.col("window_start_utc") < F.lit(fin)
    ecarts = (
        attendu.filter(revolu).exceptAll(obtenu.filter(revolu))
        .withColumn("source", F.lit("PostgreSQL"))
        .unionByName(
            obtenu.filter(revolu).exceptAll(attendu.filter(revolu))
            .withColumn("source", F.lit("flux Kafka"))
        )
    )
    if ecarts.count():
        ecarts.orderBy("window_start_utc").show(truncate=False)
        raise RuntimeError(
            "Le relevé horaire du flux ne correspond pas à PostgreSQL sur une "
            "heure révolue : ne pas publier un chiffre que la base démentirait.\n"
            "  — plus de commandes côté flux que côté base : une commande "
            "publiée sur Kafka a été SUPPRIMÉE en base après coup. Un "
            "événement publié ne se rattrape pas : remettre l'environnement "
            "à plat (python market.py reset puis python market.py lake-run).\n"
            "  — plus de commandes côté base que côté flux : le relais de "
            "l'outbox est arrêté ou en retard (voir outbox_pending_events)."
        )
    print("  heures révolues : flux et PostgreSQL d'accord, commande par commande.",
          flush=True)


# Un relancement sans nouveau message ne déclenche aucun micro-lot : on le
# retient pour republier quand même l'instantané à la fin (idempotent).
lots_traites = 0

# Mode continu : republication de l'instantané quand aucun lot n'arrive.
BATTEMENT_S = 60


def _traiter_lot(lot, batch_id):
    global lots_traites
    lots_traites += 1
    lot = lot.cache()
    nouvelles = premiere_occurrence(lot.filter(F.col("event_type") == "order_created")).select(
        "order_id", "order_ref", "occurred_at", "total_cents",
        "item_count", "total_quantity", "event_id", "kafka_offset",
    )
    payees = premiere_occurrence(lot.filter(F.col("event_type") == "order_paid")).select(
        "order_id", "order_ref", "occurred_at", "total_cents", "event_id", "kafka_offset",
    )

    if DeltaTable.isDeltaTable(spark, LIVE_PATH):
        (
            DeltaTable.forPath(spark, LIVE_PATH)
            .alias("registre")
            .merge(nouvelles.alias("commande"), "registre.order_id = commande.order_id")
            # Insertion seule : une commande déjà connue n'est jamais réécrite,
            # donc rejouer un lot ne peut pas la compter deux fois. `order_created`
            # est immuable — rien à mettre à jour.
            .whenNotMatchedInsertAll()
            .execute()
        )
    else:
        nouvelles.write.format("delta").mode("errorifexists").save(LIVE_PATH)

    # Les paiements APRÈS les créations : `order_paid` suit toujours
    # `order_created` dans la partition, et le relevé journalier joint les deux.
    amorcer_paiements()
    merge_insertion_seule(PAID_PATH, payees, PAID_SCHEMA)

    connues = spark.read.format("delta").load(LIVE_PATH).count()
    print(f"Lot {batch_id} | {nouvelles.count()} création(s), {payees.count()} paiement(s) "
          f"retenu(s), {connues} commande(s) au registre", flush=True)
    lot.unpersist()
    # Les chiffres du jour d'abord : c'est l'encadré que l'on regarde en démo.
    publier_journalier()
    publier_horaire()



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

    creations = (
        spark.readStream.format("delta").load(RAW_PATH)
        .filter(
            F.col("event_type").isin("order_created", "order_paid")
            & F.col("occurred_at").isNotNull()
            & F.col("order_id").isNotNull()
        )
        # Watermark AVANT la déduplication : c'est lui qui borne l'état retenu
        # pour reconnaître un `event_id` déjà vu.
        .withWatermark("occurred_at", WATERMARK)
        .dropDuplicatesWithinWatermark(["event_id"])
    )

    ecriture = (
        creations.writeStream.foreachBatch(traiter_lot)
        .option("checkpointLocation", CHECKPOINT_PATH)
    )
    query = (
        ecriture.trigger(processingTime="5 seconds").start()
        if len(sys.argv) > 1 and sys.argv[1] == "continu"
        else ecriture.trigger(availableNow=True).start()
    )

    # Aucun micro-lot : soit la zone `raw` est vide, soit le checkpoint dit que
    # tout a déjà été lu. Dans les deux cas on republie l'instantané, pour que la
    # commande laisse toujours l'onglet Vue d'ensemble servi (et jamais en 503).
    def sans_nouveau_lot() -> None:
        """Aucun micro-lot depuis le dernier passage : on republie quand même."""
        if not DeltaTable.isDeltaTable(spark, LIVE_PATH):
            print("Aucune commande dans le flux : registre créé vide.", flush=True)
            spark.createDataFrame([], LIVE_SCHEMA).write.format("delta").save(LIVE_PATH)
        else:
            print("Aucune nouvelle commande (checkpoint à jour) : instantané republié.",
                  flush=True)
        amorcer_paiements()
        publier_horaire()
        publier_journalier()

    if len(sys.argv) > 1 and sys.argv[1] == "continu":
        # Mode continu : la requête ne s'arrête jamais. Toutes les
        # BATTEMENT_S secondes sans nouveau lot, l'instantané est republié :
        # sa date dit alors « le job tourne, rien de neuf », et l'alerte de
        # relevé périmé ne se déclenche que si le job est vraiment arrêté.
        deja, premier, prochain_rapprochement = 0, True, 0.0
        while not query.awaitTermination(BATTEMENT_S):
            if lots_traites == deja:
                with VERROU:
                    # Le premier battement calcule tout ; les suivants redatent.
                    if premier or not redater_journalier():
                        sans_nouveau_lot()
                    else:
                        print("Aucune nouvelle commande : relevé redaté.", flush=True)
            premier = False
            deja = lots_traites
            if time.monotonic() >= prochain_rapprochement:
                # Lectures seules : hors verrou, les micro-lots continuent.
                rapprocher_postgresql()
                rapprocher_jours()
                prochain_rapprochement = time.monotonic() + RAPPROCHEMENT_S
    else:
        query.awaitTermination()
        if lots_traites == 0:
            sans_nouveau_lot()
        rapprocher_postgresql()
        rapprocher_jours()
finally:
    spark.stop()
