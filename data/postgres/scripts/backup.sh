#!/bin/sh
set -e
BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_KEEP="${BACKUP_KEEP:-7}"
STAMP="$(date +%Y%m%d_%H%M%S)"
FILE="$BACKUP_DIR/market_${STAMP}.dump"

mkdir -p "$BACKUP_DIR"
echo "▶ Sauvegarde de la base ${POSTGRES_DB} -> ${FILE}"
pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -Z 6 -f "$FILE"
pg_dumpall -U "$POSTGRES_USER" --globals-only --no-role-passwords > "$BACKUP_DIR/globals_${STAMP}.sql"

sha256sum "$FILE" > "$FILE.sha256"

ls -1t "$BACKUP_DIR"/market_*.dump 2>/dev/null | tail -n +$((BACKUP_KEEP + 1)) | while read -r old; do
  rm -f "$old" "$old.sha256" "$BACKUP_DIR/globals_$(basename "$old" .dump | sed 's/^market_//').sql"
  echo "  rotation : $(basename "$old") supprimé"
done

echo "✓ Sauvegarde terminée : $(du -h "$FILE" | cut -f1)"
echo "$FILE" > "$BACKUP_DIR/LATEST"
