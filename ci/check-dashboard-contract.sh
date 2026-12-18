#!/usr/bin/env bash
# Le contrat du dashboard est-il lisible par le service qui l'applique ?
#
# dashboard-api lit contracts/openapi/dashboard.v1.yaml au démarrage et refuse
# de démarrer si une route servie n'y est pas déclarée. Ce contrôle rejoue cette
# lecture SANS Docker ni base : une erreur de contrat est signalée dans le stage
# « contrats », pas dix minutes plus tard au démarrage du conteneur.
set -euo pipefail
cd "$(dirname "$0")/.."

python3 -m pip install --quiet --disable-pip-version-check "PyYAML==6.0.4"

CONTRACT_PATH=contracts/openapi/dashboard.v1.yaml \
PYTHONPATH=data/dashboard-api \
python3 - <<'PY'
import re
from pathlib import Path

from contract import load_operations

operations = load_operations()

# Les opérations attendues ne sont pas recopiées ici : on les lit dans le code
# qui les sert (OPERATIONS["..."] de main.py). Une route ajoutée d'un seul côté,
# contrat ou code, fait donc échouer ce contrôle, dans un sens comme dans l'autre.
servies = set(re.findall(r'OPERATIONS\["(\w+)"\]', Path("data/dashboard-api/main.py").read_text()))
if set(operations) != servies:
    raise SystemExit(
        "✖ contrat et code divergent — au contrat seulement : "
        f"{sorted(set(operations) - servies)} ; dans main.py seulement : "
        f"{sorted(servies - set(operations))}"
    )

publiques = {"getHealth", "getReady"}
mal_protegees = sorted(
    nom for nom, op in operations.items() if op.is_public != (nom in publiques)
)
if mal_protegees:
    raise SystemExit(
        f"✖ seules les sondes sont publiques, chaque route de données exige un rôle : {mal_protegees}"
    )

for nom, op in sorted(operations.items()):
    roles = ", ".join(op.required_roles) or "— publique"
    print(f"  {op.method} {op.path} ({nom}) : {roles}")
print("✔ contrat du dashboard lisible, droits déclarés sur chaque route")
PY
