#!/bin/sh
set -e
export PGOPTIONS="-c client_min_messages=warning"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
TEST_DB="market_restore_test"
HERE="$(cd "$(dirname "$0")" && pwd)"

sh "$HERE/backup.sh"
FILE="$(cat "$BACKUP_DIR/LATEST")"

echo "▶ Vérification de l'intégrité du fichier"
(cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256")

echo "▶ Restauration dans la base temporaire ${TEST_DB}"
START=$(date +%s)
psql -q -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE IF EXISTS ${TEST_DB};" -c "CREATE DATABASE ${TEST_DB};"
pg_restore -U "$POSTGRES_USER" -d "$TEST_DB" --exit-on-error -j 4 "$FILE"
END=$(date +%s)
echo "  restauration en $((END - START)) s"

FINGERPRINT_SQL="
SELECT format('%s.%s', n.nspname, c.relname) AS tbl,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text AS n
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('orders','inventory','payments','auth','ops') AND c.relkind IN ('r','p') AND NOT c.relispartition
UNION ALL SELECT 'sum:orders.total_cents',      (SELECT sum(total_cents)::text FROM orders.orders)
UNION ALL SELECT 'sum:inventory.stock.quantity',(SELECT sum(quantity)::text FROM inventory.stock)
UNION ALL SELECT 'sum:payments.amount_cents',   (SELECT sum(amount_cents)::text FROM payments.payments)
ORDER BY 1;"

psql -qAt -F ' ' -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$FINGERPRINT_SQL" > /tmp/fp_source.txt
psql -qAt -F ' ' -U "$POSTGRES_USER" -d "$TEST_DB"     -c "$FINGERPRINT_SQL" > /tmp/fp_restore.txt

echo "▶ Comparaison source / restaurée"
printf '%-40s %15s %15s  %s\n' "table / agrégat" "source" "restaurée" "résultat"
FAILED=0
while read -r tbl n_src; do
  n_rst=$(grep "^$tbl " /tmp/fp_restore.txt | awk '{print $NF}')
  if [ "$n_src" = "$n_rst" ]; then res="OK"; else res="ÉCART"; FAILED=1; fi
  printf '%-40s %15s %15s  %s\n' "$tbl" "$n_src" "$n_rst" "$res"
done < /tmp/fp_source.txt

psql -q -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE ${TEST_DB};"
if [ "$FAILED" -ne 0 ]; then
  echo "✖ La restauration ne correspond pas à la source."
  exit 1
fi
echo "✓ Restauration validée : toutes les tables et tous les agrégats sont identiques."
