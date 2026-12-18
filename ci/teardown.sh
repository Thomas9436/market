#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.."

docker compose --profile tools down -v --remove-orphans || true
echo "✔ environnement nettoyé"
