#!/bin/sh
# Crée les topics de Market, une seule fois, de façon idempotente : le conteneur
# kafka-init est relancé à chaque `python market.py up` et ne doit rien casser.
# La rétention est RÉALIGNÉE à chaque passage, pour qu'une modification de
# topics.conf soit appliquée sans supprimer le topic (et donc sans perdre les
# messages déjà écrits).
set -eu

BOOTSTRAP="${KAFKA_BOOTSTRAP:-kafka:9092}"
BIN=/opt/kafka/bin
CONF="$(dirname "$0")/topics.conf"

# Le healthcheck de compose suffit en principe ; cette boucle couvre le cas où
# le broker accepte les connexions avant d'avoir élu son contrôleur.
attente=0
until "$BIN/kafka-topics.sh" --bootstrap-server "$BOOTSTRAP" --list >/dev/null 2>&1; do
  attente=$((attente + 2))
  if [ "$attente" -gt 60 ]; then
    echo "Kafka injoignable sur $BOOTSTRAP après ${attente}s." >&2
    exit 1
  fi
  sleep 2
done

while IFS= read -r ligne; do
  case "$ligne" in
    ''|\#*) continue ;;
  esac
  # shellcheck disable=SC2086
  set -- $ligne
  nom="$1"
  partitions="$2"
  retention="$3"

  "$BIN/kafka-topics.sh" --bootstrap-server "$BOOTSTRAP" \
    --create --if-not-exists \
    --topic "$nom" \
    --partitions "$partitions" \
    --replication-factor 1 \
    --config "retention.ms=$retention" >/dev/null

  "$BIN/kafka-configs.sh" --bootstrap-server "$BOOTSTRAP" \
    --alter --entity-type topics --entity-name "$nom" \
    --add-config "retention.ms=$retention" >/dev/null

  echo "topic $nom : $partitions partition(s), rétention ${retention} ms"
done < "$CONF"

echo "Topics Kafka prêts :"
"$BIN/kafka-topics.sh" --bootstrap-server "$BOOTSTRAP" --list
