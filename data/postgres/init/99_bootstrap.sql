SELECT orders.ensure_monthly_partitions((current_date - INTERVAL '13 months')::date, 3) AS order_partitions_created;
SELECT ops.ensure_log_partitions(30, 7) AS log_partitions_created;

ANALYZE;
