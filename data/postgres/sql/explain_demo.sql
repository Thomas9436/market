\set QUIET on
\pset pager off
SET client_min_messages = warning;
SET max_parallel_workers_per_gather = 0;
SELECT customer_id AS demo_customer FROM orders.orders
GROUP BY customer_id HAVING count(*) = 3 ORDER BY customer_id LIMIT 1 \gset

\echo
\echo '============================================================================'
\echo ' DÉMO 1 — Historique des commandes d''un client (écran Commandes)'
\echo '   SELECT … WHERE customer_id = :demo_customer ORDER BY created_at DESC LIMIT 20'
\echo '============================================================================'
\echo
\echo '--- AVANT : sans index (idx_orders_customer_created supprimé le temps du test)'
BEGIN;
DROP INDEX orders.idx_orders_customer_created;
EXPLAIN (ANALYZE, BUFFERS, SUMMARY ON)
SELECT order_ref, created_at, status, total_cents
FROM orders.orders WHERE customer_id = :demo_customer
ORDER BY created_at DESC LIMIT 20;
ROLLBACK;
\echo
\echo '--- APRÈS : index composite (customer_id, created_at DESC)'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY ON)
SELECT order_ref, created_at, status, total_cents
FROM orders.orders WHERE customer_id = :demo_customer
ORDER BY created_at DESC LIMIT 20;

\echo
\echo '============================================================================'
\echo ' DÉMO 2 — Ventes d''un produit sur 30 jours (détection de rupture)'
\echo '============================================================================'
\echo
\echo '--- AVANT : sans index sur order_items.product_id'
BEGIN;
DROP INDEX orders.idx_items_product;
EXPLAIN (ANALYZE, BUFFERS, SUMMARY ON)
SELECT sum(quantity) FROM orders.order_items
WHERE product_id = 1 AND order_created_at >= now() - INTERVAL '30 days';
ROLLBACK;
\echo
\echo '--- APRÈS : index (product_id, order_created_at DESC) + élagage des partitions'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY ON)
SELECT sum(quantity) FROM orders.order_items
WHERE product_id = 1 AND order_created_at >= now() - INTERVAL '30 days';

\echo
\echo '============================================================================'
\echo ' DÉMO 3 — Partitionnement : chiffre d''affaires du jour'
\echo '   Seule la partition du mois courant est lue (les autres sont "pruned").'
\echo '============================================================================'
EXPLAIN (ANALYZE, SUMMARY ON)
SELECT count(*), sum(total_cents) FROM orders.orders
WHERE created_at >= date_trunc('day', now()) AND created_at < date_trunc('day', now()) + INTERVAL '1 day'
  AND status NOT IN ('PAYMENT_FAILED', 'CANCELLED');

\echo
\echo '============================================================================'
\echo ' DÉMO 4 — Index PARTIEL : produits en tension de stock'
\echo '   Seules les lignes où available <= safety_stock sont indexées.'
\echo '============================================================================'
SELECT pg_size_pretty(pg_relation_size('inventory.idx_stock_low')) AS taille_index_partiel,
       pg_size_pretty(pg_relation_size('inventory.stock_pkey'))    AS taille_index_complet;
SET enable_seqscan = off;
EXPLAIN (ANALYZE, SUMMARY ON)
SELECT product_id, warehouse_id, available, safety_stock
FROM inventory.stock WHERE available <= safety_stock;
RESET enable_seqscan;

\echo
\echo '============================================================================'
\echo ' DÉMO 5 — Index BRIN sur une colonne de temps (journal des mouvements)'
\echo '============================================================================'
SELECT pg_size_pretty(pg_relation_size('inventory.idx_movements_time_brin')) AS taille_brin,
       pg_size_pretty(pg_relation_size('inventory.stock_movements'))         AS taille_table;
EXPLAIN (ANALYZE, SUMMARY ON)
SELECT reason, sum(delta) FROM inventory.stock_movements
WHERE occurred_at >= now() - INTERVAL '2 days' GROUP BY reason;
