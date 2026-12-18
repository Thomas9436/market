CREATE SCHEMA payments AUTHORIZATION CURRENT_USER;
COMMENT ON SCHEMA payments IS 'Service Paiement — autorisations, refus, remboursements. Propriété exclusive de svc_payments.';

CREATE TYPE payments.payment_status AS ENUM ('PENDING', 'AUTHORIZED', 'REFUSED', 'REFUNDED');
CREATE TYPE payments.payment_method AS ENUM ('CARD', 'PAYPAL', 'APPLE_PAY', 'GIFT_CARD');

CREATE TABLE payments.payments (
  payment_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        BIGINT NOT NULL,
  amount_cents    INTEGER NOT NULL CHECK (amount_cents > 0),
  currency        CHAR(3) NOT NULL DEFAULT 'EUR' CHECK (currency = 'EUR'),
  method          payments.payment_method NOT NULL,
  status          payments.payment_status NOT NULL DEFAULT 'PENDING',
  failure_reason  VARCHAR(60),
  idempotency_key VARCHAR(64) NOT NULL UNIQUE,
  provider_ref    VARCHAR(40),
  card_last4      CHAR(4) CHECK (card_last4 ~ '^[0-9]{4}$'),
  risk_score      NUMERIC(4, 3) CHECK (risk_score BETWEEN 0 AND 1),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at    TIMESTAMPTZ,
  refunded_at     TIMESTAMPTZ,
  CONSTRAINT chk_refused_has_reason CHECK ((status = 'REFUSED') = (failure_reason IS NOT NULL)),
  CONSTRAINT chk_refund_date CHECK ((status = 'REFUNDED') = (refunded_at IS NOT NULL))
);
COMMENT ON COLUMN payments.payments.order_id IS 'Lien LOGIQUE vers orders.orders (pas de FK entre services).';
COMMENT ON COLUMN payments.payments.idempotency_key IS 'Un même paiement rejoué (retry) n''est encaissé qu''une fois.';
COMMENT ON COLUMN payments.payments.risk_score IS 'Score antifraude (0 = sûr, 1 = suspect), utilisé par la détection temps réel.';

CREATE INDEX idx_payments_order          ON payments.payments (order_id);
CREATE INDEX idx_payments_status_created ON payments.payments (status, created_at DESC);
CREATE INDEX idx_payments_created_brin   ON payments.payments USING brin (created_at);
