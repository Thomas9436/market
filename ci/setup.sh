#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

python3 market.py secrets
python3 market.py env
# La clé privée des JWT est en 0600 et monte dans auth-service, qui tourne
# sous l'utilisateur `node` (uid 1000). En local, c'est déjà le propriétaire du
# fichier ; en CI, le job tourne en root et le service ne pouvait pas la lire
# (500 à chaque connexion). On la lui donne, sans l'ouvrir à tous.
if [ "$(id -u)" = 0 ]; then
  chown 1000:1000 secrets/jwt/jwt-private.pem
fi
echo "✔ secrets éphémères et .env prêts"
