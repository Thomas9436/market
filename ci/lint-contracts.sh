#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

SPECTRAL_VERSION="6.15.0"

npx --yes "@stoplight/spectral-cli@${SPECTRAL_VERSION}" lint \
  --ruleset contracts/.spectral.yaml \
  --fail-severity warn \
  contracts/openapi/*.yaml

echo "✔ contrats conformes (Spectral ${SPECTRAL_VERSION})"
