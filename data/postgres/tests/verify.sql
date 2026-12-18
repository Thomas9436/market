\set QUIET on
\pset footer off
SET client_min_messages = warning;
BEGIN;
CREATE TEMP TABLE results (id SERIAL, category TEXT, test TEXT, ok BOOLEAN, detail TEXT);

INSERT INTO results (category, test, ok, detail)
SELECT 'volumes', 'des données sont chargées dans chaque schéma',
       (SELECT count(*) FROM orders.orders) > 0 AND (SELECT count(*) FROM inventory.stock) > 0
       AND (SELECT count(*) FROM payments.payments) > 0 AND (SELECT count(*) FROM auth.users) > 0,
       format('commandes=%s lignes=%s clients=%s stock=%s paiements=%s users=%s logs=%s',
              (SELECT count(*) FROM orders.orders), (SELECT count(*) FROM orders.order_items),
              (SELECT count(*) FROM orders.customers), (SELECT count(*) FROM inventory.stock),
              (SELECT count(*) FROM payments.payments), (SELECT count(*) FROM auth.users),
              (SELECT count(*) FROM ops.app_logs));

INSERT INTO results (category, test, ok, detail)
SELECT 'commandes', 'total commande = somme des lignes', count(*) = 0, count(*) || ' écart(s)'
FROM orders.orders o
JOIN (SELECT order_id, order_created_at, sum(line_total_cents) s, count(*) n
      FROM orders.order_items GROUP BY 1, 2) i
  ON i.order_id = o.order_id AND i.order_created_at = o.created_at
WHERE o.total_cents <> i.s OR o.item_count <> i.n;

INSERT INTO results (category, test, ok, detail)
SELECT 'commandes', 'chaque commande a au moins une ligne', count(*) = 0, count(*) || ' commande(s) vide(s)'
FROM orders.orders o
WHERE NOT EXISTS (SELECT 1 FROM orders.order_items i WHERE i.order_id = o.order_id AND i.order_created_at = o.created_at);

INSERT INTO results (category, test, ok, detail)
SELECT 'commandes', 'les partitions DEFAULT sont vides (partitions à jour)',
       (SELECT count(*) FROM orders.orders_default) + (SELECT count(*) FROM orders.order_items_default) = 0,
       (SELECT count(*) FROM orders.orders_default) || ' ligne(s) en DEFAULT';

INSERT INTO results (category, test, ok, detail)
SELECT 'commandes', 'historique de statut cohérent avec le statut courant', count(*) = 0, count(*) || ' écart(s)'
FROM orders.orders o
WHERE o.status <> (SELECT h.to_status FROM orders.order_status_history h
                   WHERE h.order_id = o.order_id ORDER BY h.changed_at DESC, h.history_id DESC LIMIT 1);

INSERT INTO results (category, test, ok, detail)
SELECT 'saga', 'paiement refusé  <=>  montant > 200 €', count(*) = 0, count(*) || ' paiement(s) incohérent(s)'
FROM payments.payments
WHERE (status = 'REFUSED') <> (amount_cents > 20000) AND status IN ('REFUSED', 'AUTHORIZED');

INSERT INTO results (category, test, ok, detail)
SELECT 'saga', 'commande PAYMENT_FAILED/CANCELLED => stock rendu (RELEASED)', count(*) = 0,
       count(*) || ' réservation(s) non rendue(s)'
FROM inventory.reservations r
JOIN orders.orders o ON o.order_id = r.order_id
WHERE o.status IN ('PAYMENT_FAILED', 'CANCELLED') AND r.status <> 'RELEASED';

INSERT INTO results (category, test, ok, detail)
SELECT 'saga', 'stock.reserved = somme des réservations RESERVED', count(*) = 0, count(*) || ' ligne(s) de stock fausse(s)'
FROM inventory.stock s
LEFT JOIN (SELECT product_id, warehouse_id, sum(quantity) q FROM inventory.reservations
           WHERE status = 'RESERVED' GROUP BY 1, 2) r USING (product_id, warehouse_id)
WHERE s.reserved <> COALESCE(r.q, 0);

INSERT INTO results (category, test, ok, detail)
SELECT 'saga', 'stock physique = somme des mouvements', count(*) = 0, count(*) || ' écart(s)'
FROM inventory.stock s
LEFT JOIN (SELECT product_id, warehouse_id, sum(delta) d FROM inventory.stock_movements GROUP BY 1, 2) m
  USING (product_id, warehouse_id)
WHERE s.quantity <> COALESCE(m.d, 0);

-- `warehouse_id IS NOT NULL` : une ligne n'obtient son entrepôt qu'au moment de
-- la réservation. Une commande refusée pour stock insuffisant est enregistrée
-- CANCELLED sans qu'un entrepôt ait été choisi (contrat : 409
-- `insufficient-stock`, « commande annulée, rien réservé ») — ses lignes n'ont
-- donc pas de lien logique à vérifier, et ne sont pas des liens cassés.
INSERT INTO results (category, test, ok, detail)
SELECT 'saga', 'toute ligne commandée référence un stock (produit, entrepôt) existant', count(*) = 0,
       count(*) || ' lien(s) logique(s) cassé(s)'
FROM orders.order_items i
WHERE i.warehouse_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM inventory.stock s WHERE s.product_id = i.product_id AND s.warehouse_id = i.warehouse_id);

DO $$
BEGIN
  BEGIN
    UPDATE inventory.stock SET reserved = quantity + 1 WHERE ctid = (SELECT ctid FROM inventory.stock LIMIT 1);
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'survente impossible (reserved > quantity)', false, 'accepté !');
  EXCEPTION WHEN check_violation THEN
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'survente impossible (reserved > quantity)', true, 'refusé par CHECK');
  END;
  BEGIN
    UPDATE orders.orders SET status = 'PENDING'
    WHERE (order_id, created_at) = (SELECT order_id, created_at FROM orders.orders WHERE status = 'DELIVERED' LIMIT 1);
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'transition DELIVERED -> PENDING interdite', false, 'acceptée !');
  EXCEPTION WHEN check_violation THEN
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'transition DELIVERED -> PENDING interdite', true, 'refusée par trigger');
  END;
  BEGIN
    INSERT INTO auth.users (email, full_name, password_hash) VALUES ('clair@market.test', 'Test', 'motdepasse');
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'mot de passe en clair refusé', false, 'accepté !');
  EXCEPTION WHEN check_violation THEN
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'mot de passe en clair refusé', true, 'seul le format bcrypt est accepté');
  END;
  BEGIN
    INSERT INTO orders.order_items (order_id, order_created_at, line_no, product_id, product_name_snapshot, quantity, unit_price_cents)
    SELECT order_id, created_at, 99, 1, 'x', 0, 100 FROM orders.orders LIMIT 1;
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'quantité 0 refusée', false, 'acceptée !');
  EXCEPTION WHEN check_violation THEN
    INSERT INTO results (category, test, ok, detail) VALUES ('contraintes', 'quantité 0 refusée', true, 'refusée par CHECK');
  END;
END $$;

DO $$
DECLARE
  cases TEXT[][] := ARRAY[
    ['svc_payments',  'orders.orders'],
    ['svc_orders',    'payments.payments'],
    ['svc_orders',    'inventory.stock'],
    ['svc_inventory', 'orders.customers'],
    ['svc_batch',     'auth.users'],
    ['svc_dashboard', 'orders.orders'],
    ['grafana_reader','orders.customers']];
  c TEXT[];
BEGIN
  FOREACH c SLICE 1 IN ARRAY cases LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', c[1]);
      EXECUTE format('SELECT 1 FROM %s LIMIT 1', c[2]);
      RESET ROLE;
      INSERT INTO results (category, test, ok, detail) VALUES ('isolation', format('%s ne lit pas %s', c[1], c[2]), false, 'lecture autorisée !');
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      INSERT INTO results (category, test, ok, detail) VALUES ('isolation', format('%s ne lit pas %s', c[1], c[2]), true, 'permission denied');
    END;
  END LOOP;
  SET LOCAL ROLE svc_orders;     PERFORM 1 FROM orders.orders LIMIT 1;      RESET ROLE;
  SET LOCAL ROLE svc_inventory;  PERFORM 1 FROM inventory.stock LIMIT 1;    RESET ROLE;
  SET LOCAL ROLE svc_payments;   PERFORM 1 FROM payments.payments LIMIT 1;  RESET ROLE;
  SET LOCAL ROLE svc_auth;       PERFORM 1 FROM auth.users LIMIT 1;         RESET ROLE;
  INSERT INTO results (category, test, ok, detail) VALUES ('isolation', 'chaque service lit son propre schéma', true, '4/4');
END $$;

CREATE TEMP TABLE plan_lines (line TEXT);
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN EXECUTE 'EXPLAIN SELECT count(*) FROM orders.orders WHERE created_at >= date_trunc(''day'', now()) AND created_at < date_trunc(''day'', now()) + interval ''1 day''' LOOP
    INSERT INTO plan_lines VALUES (r."QUERY PLAN");
  END LOOP;
END $$;
INSERT INTO results (category, test, ok, detail)
SELECT 'partitions', 'une requête "aujourd''hui" ne lit qu''1 partition (pruning)',
       count(DISTINCT substring(line FROM 'orders_[0-9]{4}_[0-9]{2}')) = 1,
       count(DISTINCT substring(line FROM 'orders_[0-9]{4}_[0-9]{2}')) || ' partition(s) lue(s) sur ' ||
       (SELECT count(*) FROM pg_inherits WHERE inhparent = 'orders.orders'::regclass)
FROM plan_lines WHERE line ~ 'orders_[0-9]{4}_[0-9]{2}';

INSERT INTO results (category, test, ok, detail)
SELECT 'sécurité', 'tous les mots de passe sont hachés bcrypt', bool_and(password_hash LIKE '$2b$12$%'),
       count(*) || ' utilisateur(s)'
FROM auth.users;

INSERT INTO results (category, test, ok, detail)
SELECT 'sécurité', 'les refus 401/403 sont tracés', count(*) > 0, count(*) || ' refus dans ops.app_logs'
FROM ops.v_access_denied;

INSERT INTO results (category, test, ok, detail)
SELECT 'sécurité', 'aucun rôle de service n''est superuser ni propriétaire d''objets', count(*) = 0, count(*) || ' anomalie(s)'
FROM pg_roles r
WHERE r.rolname IN ('svc_orders', 'svc_inventory', 'svc_payments', 'svc_auth', 'svc_catalog', 'svc_batch', 'svc_dashboard', 'grafana_reader')
  AND (r.rolsuper OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner = r.oid));

-- L'outbox doit rester relayable : le relais d'orders-service lit les lignes non
-- publiées DANS L'ORDRE de seq. Sans la colonne seq, deux événements écrits dans
-- la même transaction partiraient dans un ordre arbitraire ; sans l'index
-- partiel, chaque tour de relais balaierait toute la table.
INSERT INTO results (category, test, ok, detail)
SELECT 'temps réel', 'outbox relayable : colonne seq + index partiel sur les non publiés',
       (SELECT count(*) FROM pg_attribute a
         WHERE a.attrelid = 'orders.outbox'::regclass AND a.attname = 'seq' AND NOT a.attisdropped) = 1
       AND EXISTS (SELECT 1 FROM pg_index i
                    WHERE i.indrelid = 'orders.outbox'::regclass AND i.indpred IS NOT NULL
                      AND pg_get_indexdef(i.indexrelid) LIKE '%(seq)%published_at IS NULL%')
       AND NOT EXISTS (SELECT 1 FROM orders.outbox WHERE published_at < created_at),
       format('en attente=%s publiés=%s',
              (SELECT count(*) FROM orders.outbox WHERE published_at IS NULL),
              (SELECT count(*) FROM orders.outbox WHERE published_at IS NOT NULL));

-- Même exigence pour l'outbox du Stock : stock-service y écrit `stock_changed`
-- dans la transaction qui bouge le stock, et son relais publie par ordre de seq
-- sur market.stock.events. La clé de partition est l'entrepôt : aggregate_id
-- doit donc toujours être renseigné, sinon Spark perd l'ordre des mouvements
-- d'un entrepôt.
INSERT INTO results (category, test, ok, detail)
SELECT 'temps réel', 'outbox stock relayable : seq + index partiel + entrepôt en clé',
       (SELECT count(*) FROM pg_attribute a
         WHERE a.attrelid = 'inventory.outbox'::regclass AND a.attname = 'seq' AND NOT a.attisdropped) = 1
       AND EXISTS (SELECT 1 FROM pg_index i
                    WHERE i.indrelid = 'inventory.outbox'::regclass AND i.indpred IS NOT NULL
                      AND pg_get_indexdef(i.indexrelid) LIKE '%(seq)%published_at IS NULL%')
       AND NOT EXISTS (SELECT 1 FROM inventory.outbox
                        WHERE aggregate_id IS NULL OR published_at < created_at),
       format('en attente=%s publiés=%s',
              (SELECT count(*) FROM inventory.outbox WHERE published_at IS NULL),
              (SELECT count(*) FROM inventory.outbox WHERE published_at IS NOT NULL));

SELECT id AS "#", category AS "catégorie", CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS "résultat", test, detail AS "détail"
FROM results ORDER BY id;

SELECT format('%s / %s tests réussis', count(*) FILTER (WHERE ok), count(*)) AS "bilan" FROM results;
SELECT bool_or(NOT ok) AS has_failed FROM results \gset
ROLLBACK;

\if :has_failed
  DO $$ BEGIN RAISE EXCEPTION 'Des tests ont échoué (voir le tableau ci-dessus).'; END $$;
\endif
