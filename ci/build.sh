#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose config --quiet
docker compose down -v --remove-orphans
docker compose up -d postgres mongodb
python3 market.py seed --force
echo "✔ PostgreSQL et MongoDB initialisés, données et catalogue chargés"
