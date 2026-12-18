#!/usr/bin/env bash
# Vérifie la partie ÉCRITE À LA MAIN du catalogue de données du Lakehouse
# (data/lakehouse/catalog/datasets.json). La partie mesurée, elle, est produite
# par data/batch/spark/data_catalog.py, qui a besoin de MinIO : hors CI.
#
# Ce que la CI peut vérifier sans Spark, et qui casse en vrai :
#   - le fichier est du JSON valide (sinon le job du catalogue plante en démo) ;
#   - chaque jeu déclare bien description, source, responsable et job ;
#   - le job cité EXISTE dans le dépôt (un renommage de fichier périme le catalogue) ;
#   - aucun chemin n'est déclaré deux fois ;
#   - chaque chemin commence par une des quatre zones.
set -euo pipefail
cd "$(dirname "$0")/.."

python3 - <<'PY'
import json
import pathlib
import sys

fichier = pathlib.Path("data/lakehouse/catalog/datasets.json")
zones = {"raw", "staging", "curated", "consumption"}
champs = ("chemin", "zone", "format", "description", "source", "responsable", "job")
erreurs: list[str] = []

try:
    catalogue = json.loads(fichier.read_text(encoding="utf-8"))
except json.JSONDecodeError as err:
    sys.exit(f"{fichier} n'est pas du JSON valide : {err}")

jeux = catalogue.get("jeux", []) + catalogue.get("objets_json", [])
if not jeux:
    sys.exit(f"{fichier} ne déclare aucun jeu de données.")

vus: set[str] = set()
for jeu in jeux:
    chemin = jeu.get("chemin", "<sans chemin>")
    for champ in champs:
        if not jeu.get(champ):
            erreurs.append(f"{chemin} : champ « {champ} » manquant ou vide")
    if jeu.get("zone") not in zones:
        erreurs.append(f"{chemin} : zone inconnue « {jeu.get('zone')} » (attendu : {', '.join(sorted(zones))})")
    if jeu.get("zone") and not chemin.startswith(jeu["zone"] + "/"):
        erreurs.append(f"{chemin} : le chemin ne commence pas par sa zone « {jeu['zone']} »")
    if chemin in vus:
        erreurs.append(f"{chemin} : déclaré deux fois")
    vus.add(chemin)
    job = jeu.get("job")
    if job and not pathlib.Path(job).exists():
        erreurs.append(f"{chemin} : le job « {job} » n'existe pas dans le dépôt")

if erreurs:
    print("Catalogue de données incohérent :", file=sys.stderr)
    for e in erreurs:
        print(f"  - {e}", file=sys.stderr)
    sys.exit(1)

print(f"Catalogue de données : {len(jeux)} jeu(x) déclaré(s), tous complets et rattachés à un job existant.")
PY
