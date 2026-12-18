import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { ReservationDto } from "../dto/inventory.dto.js";
import type { ReservationRow, ReservationStatus } from "../entities/inventory.entity.js";

const COLUMNS = `reservation_id, order_id, product_id, warehouse_id, quantity, status,
                 created_at, updated_at, expires_at`;

export function toReservationDto(row: ReservationRow): ReservationDto {
  return {
    reservationId: row.reservation_id,
    productId: row.product_id,
    warehouseId: row.warehouse_id,
    quantity: row.quantity,
    status: row.status,
  };
}

export async function findByOrder(orderId: number): Promise<ReservationRow[]> {
  return query<ReservationRow>(
    `SELECT ${COLUMNS} FROM inventory.reservations WHERE order_id = $1 ORDER BY product_id, warehouse_id`,
    [orderId],
  );
}

export async function lockByOrder(client: PoolClient, orderId: number): Promise<ReservationRow[]> {
  const res = await client.query<ReservationRow>(
    `SELECT ${COLUMNS} FROM inventory.reservations
      WHERE order_id = $1 ORDER BY product_id, warehouse_id FOR UPDATE`,
    [orderId],
  );
  return res.rows;
}

// Idempotence portée par UNIQUE (order_id, product_id, warehouse_id) :
// renvoie undefined si la réservation existait déjà.
export async function insertReservation(
  client: PoolClient,
  r: {
    orderId: number;
    productId: number;
    warehouseId: number;
    quantity: number;
    ttlMinutes: number;
  },
): Promise<ReservationRow | undefined> {
  const res = await client.query<ReservationRow>(
    `INSERT INTO inventory.reservations (order_id, product_id, warehouse_id, quantity, expires_at)
          VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))
     ON CONFLICT (order_id, product_id, warehouse_id) DO NOTHING
       RETURNING ${COLUMNS}`,
    [r.orderId, r.productId, r.warehouseId, r.quantity, r.ttlMinutes],
  );
  return res.rows[0];
}

export async function updateStatus(
  client: PoolClient,
  reservationId: string,
  status: ReservationStatus,
): Promise<void> {
  await client.query(`UPDATE inventory.reservations SET status = $2 WHERE reservation_id = $1`, [
    reservationId,
    status,
  ]);
}

export async function countActiveByProduct(productId: number): Promise<number> {
  const rows = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM inventory.reservations
      WHERE product_id = $1 AND status = 'RESERVED'`,
    [productId],
  );
  return Number(rows[0]?.n ?? 0);
}

export async function countAnyByProduct(productId: number): Promise<number> {
  const rows = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM inventory.reservations WHERE product_id = $1`,
    [productId],
  );
  return Number(rows[0]?.n ?? 0);
}
