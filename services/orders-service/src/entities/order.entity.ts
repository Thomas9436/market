export type OrderStatus =
  | "PENDING"
  | "STOCK_RESERVED"
  | "PAID"
  | "PAYMENT_FAILED"
  | "IN_PREPARATION"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED";

export type SalesChannel = "WEB" | "MOBILE_APP" | "MARKETPLACE";

export interface OrderRow {
  order_id: string; // BIGINT -> string
  order_ref: string;
  customer_id: string;
  status: OrderStatus;
  channel: SalesChannel;
  item_count: number;
  total_cents: number;
  currency: string;
  shipping_city: string | null;
  shipping_region: string | null;
  failure_reason: string | null;
  created_at: Date;
  updated_at: Date;
  // Représentation texte de created_at : clé de partition sans perte de précision.
  created_at_key: string;
}

export interface OrderItemRow {
  order_id: string;
  order_created_at: Date;
  line_no: number;
  product_id: number;
  product_name_snapshot: string;
  warehouse_id: number | null;
  quantity: number;
  unit_price_cents: number;
  line_total_cents: number;
}

export interface RecentOrderRow {
  order_id: string;
  order_ref: string;
  created_at: Date;
  status: OrderStatus;
  total_cents: number;
  item_count: number;
  channel: SalesChannel;
  customer_ref: string;
  customer_display: string;
  shipping_region: string | null;
}

export interface StatusHistoryRow {
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  reason: string | null;
  changed_at: Date;
}

export interface IdempotencyRow {
  idempotency_key: string;
  request_hash: string;
  order_id: string;
  order_created_at_key: string;
  response_status: number;
}

/** Ligne de `orders.outbox`, telle que PostgreSQL la renvoie. */
export interface OutboxRow {
  event_id: string;
  seq: string; // BIGINT -> string : ordre d'écriture, lu par le relais

  aggregate_type: string;
  aggregate_id: string; // BIGINT -> string
  event_type: string;
  payload: Record<string, unknown>;
  created_at: Date;
  published_at: Date | null;
}
