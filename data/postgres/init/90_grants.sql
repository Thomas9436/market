-- Les fonctions SECURITY DEFINER ne doivent pas être exécutables par tous.
REVOKE EXECUTE ON FUNCTION orders.ensure_monthly_partitions(DATE, INT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION ops.ensure_log_partitions(INT, INT)         FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION ops.purge_logs(INT)                         FROM PUBLIC;

GRANT USAGE ON SCHEMA orders TO svc_orders;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA orders TO svc_orders;
GRANT DELETE ON orders.outbox, orders.idempotency_keys TO svc_orders;
REVOKE INSERT, UPDATE ON orders.status_transitions FROM svc_orders;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA orders TO svc_orders;
ALTER DEFAULT PRIVILEGES IN SCHEMA orders GRANT SELECT, INSERT, UPDATE ON TABLES TO svc_orders;
ALTER DEFAULT PRIVILEGES IN SCHEMA orders GRANT USAGE, SELECT ON SEQUENCES TO svc_orders;

GRANT USAGE ON SCHEMA inventory TO svc_inventory;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA inventory TO svc_inventory;
GRANT DELETE ON inventory.stock TO svc_inventory;
-- Même droit que sur orders.outbox : prévu pour la purge des événements publiés
-- (aucun service ne les supprime encore ; l'outbox garde tout l'historique).
GRANT DELETE ON inventory.outbox TO svc_inventory;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA inventory TO svc_inventory;
ALTER DEFAULT PRIVILEGES IN SCHEMA inventory GRANT SELECT, INSERT, UPDATE ON TABLES TO svc_inventory;
ALTER DEFAULT PRIVILEGES IN SCHEMA inventory GRANT USAGE, SELECT ON SEQUENCES TO svc_inventory;

GRANT USAGE ON SCHEMA payments TO svc_payments;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA payments TO svc_payments;
ALTER DEFAULT PRIVILEGES IN SCHEMA payments GRANT SELECT, INSERT, UPDATE ON TABLES TO svc_payments;

GRANT USAGE ON SCHEMA auth TO svc_auth;
GRANT SELECT ON ALL TABLES IN SCHEMA auth TO svc_auth;
GRANT INSERT, UPDATE ON auth.users, auth.user_roles, auth.service_accounts, auth.refresh_tokens TO svc_auth;
GRANT DELETE ON auth.user_roles, auth.refresh_tokens TO svc_auth;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth GRANT SELECT ON TABLES TO svc_auth;

-- svc_catalog et svc_dashboard n'ont QUE ce droit : les produits sont dans MongoDB,
-- les chiffres du dashboard dans le Lakehouse ; en SQL, ces deux-là n'écrivent que
-- leurs refus 401/403 dans ops.app_logs.
GRANT USAGE ON SCHEMA ops TO svc_orders, svc_inventory, svc_payments, svc_auth, svc_catalog, svc_batch, svc_dashboard, grafana_reader;
GRANT INSERT ON ops.app_logs TO svc_orders, svc_inventory, svc_payments, svc_auth, svc_catalog, svc_batch, svc_dashboard;
GRANT USAGE ON SEQUENCE ops.app_logs_log_id_seq TO svc_orders, svc_inventory, svc_payments, svc_auth, svc_catalog, svc_batch, svc_dashboard;
GRANT SELECT ON ops.app_logs, ops.v_access_denied, ops.purge_history TO grafana_reader, svc_batch;
GRANT EXECUTE ON FUNCTION ops.purge_logs(INT), ops.ensure_log_partitions(INT, INT) TO svc_batch;

GRANT USAGE ON SCHEMA orders, inventory, payments TO svc_batch;
GRANT SELECT ON ALL TABLES IN SCHEMA orders, inventory, payments TO svc_batch;
ALTER DEFAULT PRIVILEGES IN SCHEMA orders, inventory, payments GRANT SELECT ON TABLES TO svc_batch;
GRANT EXECUTE ON FUNCTION orders.ensure_monthly_partitions(DATE, INT) TO svc_batch;

GRANT USAGE ON SCHEMA inventory TO grafana_reader;
GRANT SELECT ON inventory.v_warehouse_fill TO grafana_reader;
