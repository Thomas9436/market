export type ReservationStatus = "RESERVED" | "RELEASED" | "CONSUMED";

export type MovementReason = "INITIAL_LOAD" | "RESTOCK" | "SALE" | "RETURN" | "ADJUSTMENT";

export interface WarehouseRow {
  warehouse_id: number;
  code: string;
  name: string;
  city: string;
  region: string;
  capacity_units: number;
  alert_threshold_pct: string;
  is_active: boolean;
}

export interface WarehouseFillRow {
  warehouse_id: number;
  code: string;
  name: string;
  city: string;
  region: string;
  capacity_units: number;
  alert_threshold_pct: string;
  units_in_stock: number;
  fill_rate_pct: string;
  status: "NORMAL" | "SATURATION_PROCHE";
}

export interface StockRow {
  product_id: number;
  warehouse_id: number;
  quantity: number;
  reserved: number;
  available: number;
  safety_stock: number;
  version: number;
  updated_at: Date;
}

export interface ProductAvailabilityRow {
  product_id: number;
  quantity: number;
  reserved: number;
  available: number;
  safety_stock: number;
  low_somewhere: boolean;
  warehouses: string;
}

export interface ReservationRow {
  reservation_id: string;
  order_id: string;
  product_id: number;
  warehouse_id: number;
  quantity: number;
  status: ReservationStatus;
  created_at: Date;
  updated_at: Date;
  expires_at: Date;
}

/** Ligne de `inventory.outbox`, telle que PostgreSQL la renvoie. */
export interface OutboxRow {
  event_id: string;
  seq: string; // BIGINT -> string : ordre d'écriture, lu par le relais
  aggregate_type: string;
  aggregate_id: string; // BIGINT -> string : warehouse_id, clé de partition
  event_type: string;
  payload: Record<string, unknown>;
  created_at: Date;
  published_at: Date | null;
}
