#!/usr/bin/env bash
# Lance la suite de bout en bout contre la plateforme DÉJÀ DÉMARRÉE
# (`python market.py up`). Les arguments sont passés à pytest tels quels :
#
#   bash ci/tests/e2e/run.sh                 # tout
#   bash ci/tests/e2e/run.sh test_saga.py    # un seul module
#   bash ci/tests/e2e/run.sh -k rbac -x      # filtrer, s'arrêter au premier échec
set -euo pipefail
cd "$(dirname "$0")"

# Deux dépendances, toutes deux usuelles : pytest pour exécuter, PyYAML pour
# lire les contrats OpenAPI (les droits testés viennent de là, pas d'une liste
# recopiée). Le client HTTP, lui, n'utilise que la bibliothèque standard.
if ! python3 -c "import pytest, yaml" 2>/dev/null; then
  echo "→ installation de pytest et PyYAML…"
  python3 -m pip install --quiet --disable-pip-version-check pytest pyyaml
fi

exec python3 -m pytest -q "$@"
