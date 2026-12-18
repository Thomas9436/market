WITH eligible_payments AS (
    SELECT order_id, MAX(processed_at) AS processed_at
    FROM payments.payments
    WHERE status IN ('AUTHORIZED', 'REFUNDED')
    GROUP BY order_id
    HAVING COUNT(*) = 1 AND MAX(processed_at) IS NOT NULL
),
unique_orders AS (
    SELECT order_id, MAX(created_at) AS created_at
    FROM orders.orders
    GROUP BY order_id
    HAVING COUNT(*) = 1
)
SELECT
    (p.processed_at AT TIME ZONE 'Europe/Paris')::date AS sales_date,
    COUNT(DISTINCT p.order_id) AS gross_transactions,
    SUM(i.line_total_cents) AS gross_sales_cents,
    SUM(i.quantity) AS gross_units_sold
FROM eligible_payments p
JOIN unique_orders o ON o.order_id = p.order_id
JOIN orders.order_items i
  ON i.order_id = o.order_id AND i.order_created_at = o.created_at
GROUP BY 1
