#!/bin/sh
set -e

for v in POSTGRES_USER POSTGRES_DB PG_SVC_ORDERS_PASSWORD PG_SVC_INVENTORY_PASSWORD \
         PG_SVC_PAYMENTS_PASSWORD PG_SVC_AUTH_PASSWORD PG_SVC_CATALOG_PASSWORD PG_SVC_BATCH_PASSWORD \
         PG_SVC_DASHBOARD_PASSWORD PG_GRAFANA_READER_PASSWORD PG_MONITORING_PASSWORD; do
  eval "val=\${$v:-}"
  if [ -z "$val" ]; then
    echo "ERREUR : variable $v absente. Lancez 'python market.py env' (voir README)." >&2
    exit 1
  fi
done

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v db="$POSTGRES_DB" \
  -v pw_orders="$PG_SVC_ORDERS_PASSWORD" \
  -v pw_inventory="$PG_SVC_INVENTORY_PASSWORD" \
  -v pw_payments="$PG_SVC_PAYMENTS_PASSWORD" \
  -v pw_auth="$PG_SVC_AUTH_PASSWORD" \
  -v pw_catalog="$PG_SVC_CATALOG_PASSWORD" \
  -v pw_batch="$PG_SVC_BATCH_PASSWORD" \
  -v pw_dashboard="$PG_SVC_DASHBOARD_PASSWORD" \
  -v pw_grafana="$PG_GRAFANA_READER_PASSWORD" \
  -v pw_monitoring="$PG_MONITORING_PASSWORD" <<'EOSQL'

-- Mots de passe stockés en SCRAM-SHA-256 (défaut PG >= 14), jamais en clair.
SET password_encryption = 'scram-sha-256';

-- ---------------------------------------------------------------------------
-- Rôles des microservices.
-- CONNECTION LIMIT = "bulkhead" côté base : un service qui s'emballe ne peut
-- pas consommer toutes les connexions du serveur et bloquer les autres.
-- ---------------------------------------------------------------------------
CREATE ROLE svc_orders     LOGIN PASSWORD :'pw_orders'     CONNECTION LIMIT 20;
CREATE ROLE svc_inventory  LOGIN PASSWORD :'pw_inventory'  CONNECTION LIMIT 20;
CREATE ROLE svc_payments   LOGIN PASSWORD :'pw_payments'   CONNECTION LIMIT 15;
CREATE ROLE svc_auth       LOGIN PASSWORD :'pw_auth'       CONNECTION LIMIT 10;
-- Catalogue : ses données sont dans MongoDB, ce rôle ne sert qu'à écrire dans ops.app_logs
-- (traçabilité des refus 401/403). Il n'a aucun schéma PostgreSQL.
CREATE ROLE svc_catalog    LOGIN PASSWORD :'pw_catalog'    CONNECTION LIMIT 10;

-- Batch Java Spring : export vers le Data Lake + maintenance (purge, partitions).
CREATE ROLE svc_batch      LOGIN PASSWORD :'pw_batch'      CONNECTION LIMIT 5;
-- API Dashboard (BFF, data/dashboard-api/) : ses chiffres viennent du Lakehouse,
-- pas de PostgreSQL. Comme svc_catalog, ce rôle ne sert QU'À tracer les refus
-- 401/403 dans ops.app_logs : il ne lit aucune table métier.
CREATE ROLE svc_dashboard  LOGIN PASSWORD :'pw_dashboard'  CONNECTION LIMIT 5;
-- Grafana : lecture seule des logs applicatifs (schéma ops).
CREATE ROLE grafana_reader LOGIN PASSWORD :'pw_grafana'    CONNECTION LIMIT 5;
-- postgres-exporter (Prometheus) : rôle système pg_monitor, aucune donnée métier.
CREATE ROLE monitoring     LOGIN PASSWORD :'pw_monitoring' CONNECTION LIMIT 3;
GRANT pg_monitor TO monitoring;

-- Personne ne se connecte à `market` sans y être explicitement autorisé.
REVOKE CONNECT, TEMPORARY ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO svc_orders, svc_inventory, svc_payments, svc_auth,
                                    svc_catalog, svc_batch, svc_dashboard, grafana_reader, monitoring;

-- Fuseau horaire métier : les dates des commandes s'affichent à l'heure de Paris.
ALTER DATABASE :"db" SET timezone TO 'Europe/Paris';

-- Timeouts par rôle = pattern "timeout" appliqué à la base : une requête
-- lente ou une transaction oubliée ne bloque pas indéfiniment des verrous.
ALTER ROLE svc_orders    SET statement_timeout = '5s';
ALTER ROLE svc_inventory SET statement_timeout = '3s';
ALTER ROLE svc_payments  SET statement_timeout = '5s';
ALTER ROLE svc_auth      SET statement_timeout = '3s';
ALTER ROLE svc_catalog   SET statement_timeout = '3s';
ALTER ROLE svc_batch     SET statement_timeout = '30min';
ALTER ROLE svc_dashboard SET statement_timeout = '3s';
ALTER ROLE grafana_reader SET statement_timeout = '15s';
ALTER ROLE svc_orders    SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE svc_inventory SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE svc_payments  SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE svc_auth      SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE svc_catalog   SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE svc_dashboard SET idle_in_transaction_session_timeout = '30s';

-- Chaque service ne "voit" que son schéma par défaut.
ALTER ROLE svc_orders    SET search_path = orders;
ALTER ROLE svc_inventory SET search_path = inventory;
ALTER ROLE svc_payments  SET search_path = payments;
ALTER ROLE svc_auth      SET search_path = auth;
ALTER ROLE svc_catalog   SET search_path = ops;
ALTER ROLE svc_dashboard SET search_path = ops;
ALTER ROLE grafana_reader SET search_path = ops;
EOSQL

echo "00_roles_and_databases : rôles et bases créés."
