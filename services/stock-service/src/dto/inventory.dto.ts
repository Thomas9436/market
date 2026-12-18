import type { ReservationStatus } from "../entities/inventory.entity.js";

export interface WarehouseFillDto {
  warehouseId: number;
  code: string;
  name: string;
  city: string;
  region: string;
  capacityUnits: number;
  alertThresholdPct: number;
  unitsInStock: number;
  fillRatePct: number;
  status: "NORMAL" | "SATURATION_PROCHE";
}

export interface StockLineDto {
  productId: number;
  warehouseId: number;
  quantity: number;
  reserved: number;
  available: number;
  safetyStock: number;
  version: number;
  updatedAt: string;
}

export interface ProductInventoryDto {
  productId: number;
  quantity: number;
  reserved: number;
  available: number;
  safetyStock: number;
  lowSomewhere: boolean;
  warehouses: Omit<StockLineDto, "productId">[];
}

export interface CreateInventoryLineDto {
  productId: number;
  warehouseId: number;
  quantity: number;
  safetyStock?: number;
}

export interface UpdateInventoryDto {
  warehouseId: number;
  quantity: number;
  safetyStock?: number;
  reason?: "ADJUSTMENT" | "RESTOCK" | "RETURN";
  reference?: string;
}

export interface CreateReservationDto {
  orderId: number;
  preferredRegion?: string;
  items: { productId: number; quantity: number }[];
}

export interface ReservationDto {
  reservationId: string;
  productId: number;
  warehouseId: number;
  quantity: number;
  status: ReservationStatus;
}

export interface ReservationSetDto {
  orderId: number;
  status: ReservationStatus;
  expiresAt: string | null;
  reservations: ReservationDto[];
}

export interface HealthDto {
  status: "ok";
  service: string;
  version: string;
  uptimeS: number;
}

export interface ReadinessDto {
  status: "ready";
  checks: { postgres: { status: "up"; latencyMs: number; poolIdle: number } };
}
