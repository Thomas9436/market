#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

JS_YAML_VERSION="4.1.0"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

for yaml in contracts/openapi/*.yaml; do
  name="$(basename "${yaml%.yaml}").json"
  npx --yes "js-yaml@${JS_YAML_VERSION}" "$yaml" > "$OUT/$name"
done

node ci/check-contracts-rbac.mjs "$@" "$OUT"/*.json
