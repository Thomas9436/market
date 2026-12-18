"""Catalogue de données du Lakehouse (volet 2) : origine, responsable, fraîcheur.

Le sujet demande un catalogue qui dise, pour chaque jeu de données, **d'où il
vient, qui en répond et quand il a été mis à jour**. Un tableau écrit à la main
répond aux deux premières questions et ment sur la troisième dès le lendemain.

Ce job garde donc la partie humaine dans un fichier versionné
(`data/lakehouse/catalog/datasets.json` : description, source, responsable) et
MESURE le reste sur les tables elles-mêmes : version Delta, date du dernier
commit, opération, nombre de lignes, nombre de colonnes. Il publie le résultat
dans `consumption/catalog/data-catalog.json` et imprime un tableau lisible.

Il **balaie aussi les quatre buckets** à la recherche de tables Delta absentes
du fichier versionné : un jeu publié sans être catalogué est signalé, et le job
échoue si `--strict` est passé. C'est ce qui empêche le catalogue de se
périmer en silence.
"""
import datetime as dt
import json
import os
import sys

from delta.tables import DeltaTable
from pyspark.sql import SparkSession

DESCRIPTEUR = os.environ.get("CATALOG_DESCRIPTOR", "/catalogue/datasets.json")
SORTIE = "s3a://consumption/catalog/data-catalog.json"
BUCKETS = ("raw", "staging", "curated", "consumption")
strict = "--strict" in sys.argv[1:]

spark = (
    SparkSession.builder.appName("market-data-catalog")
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

jvm = spark.sparkContext._jvm
hadoop_conf = spark.sparkContext._jsc.hadoopConfiguration()


def chemin_hadoop(uri: str):
    return jvm.org.apache.hadoop.fs.Path(uri)


def existe(uri: str) -> bool:
    p = chemin_hadoop(uri)
    return p.getFileSystem(hadoop_conf).exists(p)


def ecrire_json(uri: str, contenu: dict) -> None:
    """Écrit UN objet JSON nommé (pas un dossier de part-files)."""
    p = chemin_hadoop(uri)
    flux = p.getFileSystem(hadoop_conf).create(p, True)
    try:
        flux.write(bytearray(json.dumps(contenu, ensure_ascii=False, indent=2).encode("utf-8")))
    finally:
        flux.close()


def tables_delta_presentes() -> set[str]:
    """Balaie les buckets et renvoie les chemins contenant un `_delta_log`."""
    trouvees: set[str] = set()

    def descendre(prefixe: str, profondeur: int) -> None:
        if profondeur > 4:
            return
        p = chemin_hadoop(f"s3a://{prefixe}/")
        fs = p.getFileSystem(hadoop_conf)
        if not fs.exists(p):
            return
        for statut in fs.listStatus(p):
            if not statut.isDirectory():
                continue
            nom = statut.getPath().getName()
            if nom.startswith("_") or nom.startswith("."):
                continue
            enfant = f"{prefixe}/{nom}"
            if existe(f"s3a://{enfant}/_delta_log"):
                trouvees.add(enfant)
            else:
                descendre(enfant, profondeur + 1)

    for bucket in BUCKETS:
        descendre(bucket, 0)
    return trouvees


def decrire_parquet(jeu: dict, fiche: dict) -> dict:
    """Un instantané Parquet n'a pas d'historique : sa fraîcheur est la date
    du fichier le plus récent du dossier."""
    uri = f"s3a://{jeu['chemin']}/"
    p = chemin_hadoop(uri)
    fs = p.getFileSystem(hadoop_conf)
    fichiers = [s for s in fs.listStatus(p) if not s.getPath().getName().startswith("_")]
    derniere = max(s.getModificationTime() for s in fichiers)
    donnees = spark.read.parquet(uri)
    fiche.update(
        etat="publiée",
        derniere_operation="WRITE (Parquet, sans historique)",
        derniere_mise_a_jour=dt.datetime.fromtimestamp(
            derniere / 1000, dt.timezone.utc
        ).isoformat(),
        lignes=donnees.count(),
        colonnes=len(donnees.columns),
    )
    return fiche


def decrire_table(jeu: dict) -> dict:
    """Ajoute à la fiche écrite à la main ce que la table dit d'elle-même."""
    uri = f"s3a://{jeu['chemin']}/"
    fiche = {k: v for k, v in jeu.items() if not k.startswith("_")}
    if jeu.get("format") == "parquet":
        return decrire_parquet(jeu, fiche) if existe(uri) else {
            **fiche, "etat": "absente",
            "remarque": "Jamais publiée sur ce poste : lancer le job indiqué.",
        }
    if not existe(f"{uri}_delta_log"):
        fiche["etat"] = "absente"
        fiche["remarque"] = "Jamais publiée sur ce poste : lancer le job indiqué."
        return fiche

    table = DeltaTable.forPath(spark, uri)
    dernier = table.history(1).collect()[0]
    donnees = spark.read.format("delta").load(uri)
    fiche.update(
        etat="publiée",
        version_delta=int(dernier["version"]),
        derniere_operation=dernier["operation"],
        derniere_mise_a_jour=dernier["timestamp"].astimezone(dt.timezone.utc).isoformat(),
        lignes=donnees.count(),
        colonnes=len(donnees.columns),
    )
    return fiche


def decrire_objet(jeu: dict) -> dict:
    """Pour un objet JSON publié, la fraîcheur est la date de l'objet."""
    uri = f"s3a://{jeu['chemin']}"
    fiche = {k: v for k, v in jeu.items() if not k.startswith("_")}
    p = chemin_hadoop(uri)
    fs = p.getFileSystem(hadoop_conf)
    if not fs.exists(p):
        fiche["etat"] = "absent"
        fiche["remarque"] = "Jamais publié sur ce poste : lancer le job indiqué."
        return fiche
    statut = fs.getFileStatus(p)
    fiche.update(
        etat="publié",
        derniere_mise_a_jour=dt.datetime.fromtimestamp(
            statut.getModificationTime() / 1000, dt.timezone.utc
        ).isoformat(),
        octets=statut.getLen(),
    )
    return fiche


try:
    spark.sparkContext.setLogLevel("WARN")

    with open(DESCRIPTEUR, encoding="utf-8") as f:
        descripteur = json.load(f)

    tables = [decrire_table(j) for j in descripteur["jeux"]]
    objets = [decrire_objet(j) for j in descripteur["objets_json"]]

    catalogues = {j["chemin"] for j in descripteur["jeux"]}
    presentes = tables_delta_presentes()
    non_cataloguees = sorted(presentes - catalogues)
    # Les checkpoints de Spark ne sont pas des jeux de données : ils ne se lisent
    # pas et n'ont pas de responsable métier.
    non_cataloguees = [c for c in non_cataloguees if "/_checkpoints/" not in f"/{c}/"]

    catalogue = {
        "genere_le": dt.datetime.now(dt.timezone.utc).isoformat(),
        "zones": {
            "raw": "Données reçues telles quelles, jamais corrigées. Courriel encore en clair.",
            "staging": "Nettoyage, dédoublonnage, pseudonymisation du courriel. Rien n'en sort sans contrôle.",
            "curated": "Données validées et conformées ; les lignes rejetées partent en quarantaine.",
            "consumption": "Jeux prêts à être servis aux écrans et aux API, agrégés et stables.",
        },
        "tables": tables,
        "objets": objets,
        "tables_non_cataloguees": non_cataloguees,
    }
    ecrire_json(SORTIE, catalogue)

    largeur = max(len(t["chemin"]) for t in tables + objets) + 2
    print(f"Catalogue de données — {catalogue['genere_le']}", flush=True)
    print("", flush=True)
    print(
        f"{'Jeu de données'.ljust(largeur)}{'Zone':<13}{'Lignes':>10}  "
        f"{'Version':>7}  {'Dernière mise à jour (UTC)':<27}Responsable",
        flush=True,
    )
    for fiche in tables + objets:
        lignes = f"{fiche['lignes']:,}".replace(",", " ") if "lignes" in fiche else "—"
        version = str(fiche.get("version_delta", "—"))
        maj = (fiche.get("derniere_mise_a_jour") or "—")[:19].replace("T", " ")
        print(
            f"{fiche['chemin'].ljust(largeur)}{fiche['zone']:<13}{lignes:>10}  "
            f"{version:>7}  {maj:<27}{fiche['responsable']}",
            flush=True,
        )

    absents = [f["chemin"] for f in tables + objets if f["etat"].startswith("abs")]
    print("", flush=True)
    print(
        f"{len(tables)} table(s) Delta et {len(objets)} objet(s) JSON catalogués, "
        f"dont {len(absents)} pas encore publié(s) sur ce poste.",
        flush=True,
    )
    if absents:
        print("   Jamais publiés ici : " + ", ".join(absents), flush=True)
    if non_cataloguees:
        print("", flush=True)
        print(
            "ATTENTION — table(s) Delta publiées mais ABSENTES du catalogue : "
            + ", ".join(non_cataloguees),
            flush=True,
        )
        print(
            "   Les déclarer dans data/lakehouse/catalog/datasets.json "
            "(description, source, responsable).",
            flush=True,
        )
    else:
        print("Aucune table Delta publiée hors catalogue : le catalogue est complet.", flush=True)
    print(f"Catalogue publié dans {SORTIE}", flush=True)

    if strict and non_cataloguees:
        raise SystemExit("Catalogue incomplet : voir les tables signalées ci-dessus.")
finally:
    spark.stop()
