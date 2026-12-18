-- Le premier import incrémental relit les lignes existantes après migration.
BEGIN;

ALTER TABLE orders.order_items
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE TRIGGER trg_order_items_touch
  BEFORE UPDATE ON orders.order_items
  FOR EACH ROW EXECUTE FUNCTION orders.touch_updated_at();

CREATE INDEX IF NOT EXISTS idx_order_items_updated_at
  ON orders.order_items (updated_at);

COMMIT;
