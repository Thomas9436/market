#!/usr/bin/env bash
# Tests de bout en bout en intégration continue : démarre la plateforme
# ENTIÈRE, attend qu'elle réponde, joue la suite, range la preuve.
#
# Appelé après ci/setup.sh et ci/build.sh (secrets, .env, bases chargées).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "${CI:-}" ]; then
  # Le disque du runner est petit (≈ 8 Go libres) : les images finales y
  # tiennent, pas les 7 constructions menées de front avec leurs étages
  # intermédiaires. En CI, on construit donc une image à la fois et on vide le
  # cache de construction entre deux. En local, rien ne change.
  echo "→ construction des images une à une (CI)…"
  docker builder prune -af >/dev/null
  for service in $(docker compose config --format json | python3 -c '
import json, sys
print(" ".join(n for n, s in json.load(sys.stdin)["services"].items() if "build" in s))'); do
    docker compose build "$service"
    docker builder prune -af >/dev/null
  done
  docker system df
fi
echo "→ démarrage de la plateforme complète…"
docker compose up -d

# Les healthchecks de docker-compose disent quand un service est prêt ; on
# attend la GATEWAY et la BOUTIQUE, les deux seules portes que les tests
# utilisent. Un service lent ne doit pas se traduire par vingt échecs.
attendre() {
  local nom="$1" essais=60
  shift
  until curl -fsS -o /dev/null "$@"; do
    essais=$((essais - 1))
    if [ "$essais" -le 0 ]; then
      echo "ERREUR : $nom ne répond pas"
      docker compose ps
      exit 1
    fi
    sleep 5
  done
  echo "✔ $nom répond"
}

PORT_GATEWAY="$(grep -m1 '^GATEWAY_PORT=' .env | cut -d= -f2 || true)"
PORT_SHOP="$(grep -m1 '^SHOP_PORT=' .env | cut -d= -f2 || true)"
HOTE="${MARKET_HOST:-localhost}"
attendre "la boutique" "http://${HOTE}:${PORT_SHOP:-3000}/"
# La gateway ne route ni /health ni /metrics : on la sonde par la seule route
# publique réelle, le champ `health` du catalogue (déclaré sans rôle). En POST,
# parce qu'Apollo refuse un GET sans en-tête de préflight (protection CSRF).
attendre "la gateway" -X POST -H "content-type: application/json" \
  --data '{"query":"{ health { status } }"}' \
  "http://${HOTE}:${PORT_GATEWAY:-8080}/graphql"

mkdir -p docs/evidence
bash ci/tests/e2e/run.sh -ra | tee docs/evidence/e2e.txt
