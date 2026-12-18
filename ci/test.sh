#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

python3 market.py verify
python3 market.py explain
python3 market.py restore-test
python3 market.py verify-catalog
echo "✔ verify + explain + restore-test + verify-catalog réussis"
