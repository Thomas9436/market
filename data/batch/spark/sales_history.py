"""Publie l'historique des ventes de la Vue d'ensemble dans la zone consumption.

Le relevé horaire du flux (`orders-hourly.json`) ne voit que les commandes
passées par Kafka depuis le démarrage des flux. Les 120 000 commandes du jeu de
données, elles, sont écrites en base sans passer par Kafka : seul le batch les
connaît. Ce job les rend visibles, SANS rien recalculer depuis PostgreSQL : il
part des agrégats de ventes déjà produits et rapprochés ligne à ligne avec la
base par `verify_gross_sales.py`.

Sortie : un seul objet JSON, `s3a://consumption/overview/sales-history.json`,
servi par `GET /v1/dashboard/sales-history` (contrat dashboard.v1.yaml).

Définition (la même partout) : une vente est une commande PAYÉE, datée du
paiement, à Paris.
"""
import datetime as dt
import json

from pyspark.sql import SparkSession, functions as F

CONSUMPTION = "s3a://consumption/postgres"
DAILY_PATH = f"{CONSUMPTION}/gross-sales-daily/"
BY_PRODUCT_PATH = f"{CONSUMPTION}/gross-sales-by-product-warehouse/"
LINES_PATH = f"{CONSUMPTION}/gross-sales-lines/"
WAREHOUSES_PATH = f"{CONSUMPTION}/warehouse-fill/"
ORDERS_PATH = "s3a://curated/postgres/orders/"
OUTPUT_PATH = "s3a://consumption/overview/sales-history.json"

# Période affichée : 30 jours, comparés aux 30 jours qui précèdent.
PERIODE_JOURS = 30
TOP_PRODUITS = 10

spark = (
    SparkSession.builder.appName("market-sales-history")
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


def ecrire_json(payload: dict) -> None:
    """Écrit UN objet S3, en remplaçant le précédent d'un coup."""
    octets = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    chemin = spark._jvm.org.apache.hadoop.fs.Path(OUTPUT_PATH)
    systeme = chemin.getFileSystem(spark.sparkContext._jsc.hadoopConfiguration())
    sortie = systeme.create(chemin, True)
    try:
        sortie.write(bytearray(octets))
    finally:
        sortie.close()


def panier_moyen(ventes: int, commandes: int) -> int | None:
    # Arrondi au centime ICI : deux écrans ne doivent pas l'arrondir différemment.
    return round(ventes / commandes) if commandes else None


def totaux(jours: dict[dt.date, dict], debut: dt.date, fin: dt.date) -> dict:
    retenus = [v for d, v in jours.items() if debut <= d <= fin]
    commandes = sum(v["orders"] for v in retenus)
    ventes = sum(v["revenue_cents"] for v in retenus)
    return {
        "from_day": debut.isoformat(),
        "to_day": fin.isoformat(),
        "orders": commandes,
        "revenue_cents": ventes,
        "units_sold": sum(v["units_sold"] for v in retenus),
        "average_basket_cents": panier_moyen(ventes, commandes),
    }


try:
    spark.sparkContext.setLogLevel("WARN")

    # --- Série par jour ----------------------------------------------------
    jours = {
        ligne["sales_date"]: {
            "orders": int(ligne["gross_transactions"]),
            "revenue_cents": int(ligne["gross_sales_cents"]),
            "units_sold": int(ligne["gross_units_sold"]),
        }
        for ligne in spark.read.format("delta").load(DAILY_PATH).collect()
    }
    if not jours:
        raise RuntimeError("gross-sales-daily est vide : lancez d'abord python market.py lake-run.")

    # La période finit au dernier jour de vente connu du batch, pas à « aujourd'hui » :
    # le jour en cours est celui du flux (orders-daily-live.json), pas de ce relevé.
    fin = max(jours)
    debut = fin - dt.timedelta(days=PERIODE_JOURS - 1)
    fin_precedente = debut - dt.timedelta(days=1)
    debut_precedent = fin_precedente - dt.timedelta(days=PERIODE_JOURS - 1)

    # Un jour sans vente est un ZÉRO, pas un trou : la courbe doit le montrer.
    serie = []
    for decalage in range(PERIODE_JOURS):
        jour = debut + dt.timedelta(days=decalage)
        valeurs = jours.get(jour, {"orders": 0, "revenue_cents": 0, "units_sold": 0})
        serie.append({
            "day": jour.isoformat(),
            **valeurs,
            "average_basket_cents": panier_moyen(valeurs["revenue_cents"], valeurs["orders"]),
        })

    dans_periode = (F.col("sales_date") >= F.lit(debut)) & (F.col("sales_date") <= F.lit(fin))

    # --- Produits et entrepôts ---------------------------------------------
    par_produit_entrepot = spark.read.format("delta").load(BY_PRODUCT_PATH).filter(dans_periode)

    # `gross_transactions` est un nombre de commandes DISTINCTES par jour ; une
    # commande ne tombe qu'un jour (celui de son paiement), la somme sur les
    # jours reste donc exacte par produit. Sur les entrepôts, une commande
    # servie par deux entrepôts compterait deux fois : on n'y publie pas de
    # nombre de commandes, seulement des montants et des unités.
    top_produits = (
        spark.read.format("delta").load(LINES_PATH).filter(dans_periode)
        .groupBy("product_id")
        .agg(
            F.countDistinct("order_id").alias("orders"),
            F.sum("line_total_cents").alias("revenue_cents"),
            F.sum("quantity").alias("units_sold"),
        )
        .orderBy(F.col("revenue_cents").desc(), F.col("product_id").asc())
        .limit(TOP_PRODUITS)
        .collect()
    )

    codes = {
        ligne["warehouse_id"]: ligne["code"]
        for ligne in spark.read.format("delta").load(WAREHOUSES_PATH).select("warehouse_id", "code").collect()
    }
    par_entrepot = (
        par_produit_entrepot.groupBy("warehouse_id")
        .agg(
            F.sum("gross_sales_cents").alias("revenue_cents"),
            F.sum("gross_units_sold").alias("units_sold"),
        )
        .orderBy(F.col("revenue_cents").desc())
        .collect()
    )

    # --- Canaux de vente ---------------------------------------------------
    # Le canal est une propriété de la COMMANDE : jointure des lignes de vente
    # de la période avec les commandes `curated`, sur la clé composite.
    commandes = spark.read.format("delta").load(ORDERS_PATH).select(
        "order_id", F.col("created_at").alias("order_created_at"), "channel"
    )
    par_canal = (
        spark.read.format("delta").load(LINES_PATH).filter(dans_periode)
        .join(commandes, ["order_id", "order_created_at"])
        .groupBy("channel")
        .agg(
            F.countDistinct("order_id").alias("orders"),
            F.sum("line_total_cents").alias("revenue_cents"),
        )
        .orderBy(F.col("revenue_cents").desc())
        .collect()
    )

    periode = totaux(jours, debut, fin)
    # Garde-fou : les deux sources de la période doivent dire la même chose.
    # Un écart voudrait dire que les agrégats ne viennent pas du même lake-run.
    ca_canaux = sum(int(l["revenue_cents"]) for l in par_canal)
    if ca_canaux != periode["revenue_cents"]:
        raise RuntimeError(
            f"Chiffre d'affaires incohérent sur la période : {periode['revenue_cents']} par jour, "
            f"{ca_canaux} par canal."
        )

    releve = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "timezone": "Europe/Paris",
        "period_days": PERIODE_JOURS,
        "days": serie,
        "totals": periode,
        "previous": totaux(jours, debut_precedent, fin_precedente),
        "top_products": [
            {
                "product_id": int(l["product_id"]),
                "orders": int(l["orders"]),
                "revenue_cents": int(l["revenue_cents"]),
                "units_sold": int(l["units_sold"]),
            }
            for l in top_produits
        ],
        "warehouses": [
            {
                "warehouse_id": l["warehouse_id"],
                "code": codes.get(l["warehouse_id"], "non attribué"),
                "revenue_cents": int(l["revenue_cents"]),
                "units_sold": int(l["units_sold"]),
            }
            for l in par_entrepot
        ],
        "channels": [
            {"channel": l["channel"], "orders": int(l["orders"]), "revenue_cents": int(l["revenue_cents"])}
            for l in par_canal
        ],
    }

    ecrire_json(releve)
    print(
        f"Historique publié dans {OUTPUT_PATH} | {debut} → {fin} | "
        f"{periode['orders']} commande(s), {periode['revenue_cents'] / 100:.2f} € "
        f"(30 jours précédents : {releve['previous']['revenue_cents'] / 100:.2f} €) | "
        f"{len(releve['top_products'])} produit(s) en tête, {len(releve['warehouses'])} entrepôt(s), "
        f"{len(releve['channels'])} canal/canaux — chiffre d'affaires identique par jour et par canal",
        flush=True,
    )
finally:
    spark.stop()
