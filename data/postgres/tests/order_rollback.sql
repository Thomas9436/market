-- Atomicité d'une commande : « enregistrée en entier ou pas du tout » (volet 1).
--
-- On insère l'en-tête puis une première ligne valide, et seulement ensuite une
-- deuxième ligne qui viole la contrainte de quantité. Si la transaction est bien
-- atomique, le ROLLBACK doit effacer AUSSI l'en-tête et la première ligne : c'est
-- ce que vérifie le test, pas seulement le rejet de la ligne fautive.
--
-- Lancé par `python market.py verify`. Identifiant de commande négatif tiré au
-- hasard : aucune collision possible avec les données générées (toutes positives).

SELECT customer_id FROM orders.customers ORDER BY customer_id LIMIT 1 \gset
SELECT -((random() * 1000000000)::bigint + 1) AS test_order_id,
       clock_timestamp() AS test_created_at \gset

SET ROLE svc_orders;
BEGIN;
INSERT INTO orders.orders (order_id, customer_id, item_count, total_cents, created_at)
VALUES (:test_order_id, :customer_id, 2, 100, :'test_created_at');
INSERT INTO orders.order_items
  (order_id, order_created_at, line_no, product_id, product_name_snapshot, quantity, unit_price_cents)
VALUES (:test_order_id, :'test_created_at', 1, 1, 'Test rollback', 1, 100);

-- quantity = 0 : refusé par la contrainte CHECK (23514 = check_violation).
-- L'ERROR affichée juste après est VOLONTAIRE : c'est elle qu'on provoque.
\echo '— l erreur suivante est provoquee par le test, c est le comportement attendu —'
\set ON_ERROR_STOP off
INSERT INTO orders.order_items
  (order_id, order_created_at, line_no, product_id, product_name_snapshot, quantity, unit_price_cents)
VALUES (:test_order_id, :'test_created_at', 2, 1, 'Test rollback', 0, 100);
\set failure_state :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
RESET ROLE;

SELECT (:'failure_state' = '23514'
        AND NOT EXISTS (SELECT FROM orders.orders WHERE order_id = :test_order_id)
        AND NOT EXISTS (SELECT FROM orders.order_items WHERE order_id = :test_order_id)) AS test_passed \gset
\if :test_passed
  \echo 'PASS: SQLSTATE 23514 — en-tete et premiere ligne annules avec la transaction'
\else
  \echo 'FAIL: transaction annulee partiellement, SQLSTATE' :failure_state
  SELECT 1 / 0;
\endif
