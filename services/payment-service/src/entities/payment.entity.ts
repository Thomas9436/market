export type PaymentStatus = "PENDING" | "AUTHORIZED" | "REFUSED" | "REFUNDED";
export type PaymentMethod = "CARD" | "PAYPAL" | "APPLE_PAY" | "GIFT_CARD";

export interface PaymentRow {
  payment_id: string;
  order_id: string; // BIGINT -> string
  amount_cents: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  failure_reason: string | null;
  idempotency_key: string;
  provider_ref: string | null;
  card_last4: string | null;
  risk_score: string | null; // NUMERIC(4,3)
  created_at: Date;
  processed_at: Date | null;
  refunded_at: Date | null;
}
