import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { IdempotencyRow } from "../entities/order.entity.js";

// response_status sert de marqueur d'état : 102 (Processing) tant que la saga
// tourne, puis le vrai code de réponse. Un deuxième appel avec la même clé sait
// ainsi s'il doit attendre (409) ou rejouer la réponse (200).
export const IN_PROGRESS = 102;

export async function find(key: string): Promise<IdempotencyRow | undefined> {
  const rows = await query<IdempotencyRow>(
    `SELECT idempotency_key, request_hash, order_id,
            order_created_at::text AS order_created_at_key, response_status
       FROM orders.idempotency_keys WHERE idempotency_key = $1`,
    [key],
  );
  return rows[0];
}

export async function insert(
  client: PoolClient,
  entry: { key: string; requestHash: string; orderId: string; orderCreatedAtKey: string },
): Promise<void> {
  await client.query(
    `INSERT INTO orders.idempotency_keys
       (idempotency_key, request_hash, order_id, order_created_at, response_status)
     VALUES ($1, $2, $3, $4::timestamptz, $5)`,
    [entry.key, entry.requestHash, entry.orderId, entry.orderCreatedAtKey, IN_PROGRESS],
  );
}

export async function complete(key: string, responseStatus: number): Promise<void> {
  await query(`UPDATE orders.idempotency_keys SET response_status = $2 WHERE idempotency_key = $1`, [
    key,
    responseStatus,
  ]);
}

// Une saga interrompue (service tué) laisserait la clé en 102 pour toujours :
// au-delà du délai, on considère la tentative abandonnée.
export async function isStale(row: IdempotencyRow, timeoutSeconds: number): Promise<boolean> {
  if (row.response_status !== IN_PROGRESS) return false;
  const rows = await query<{ stale: boolean }>(
    `SELECT (created_at < now() - make_interval(secs => $2)) AS stale
       FROM orders.idempotency_keys WHERE idempotency_key = $1`,
    [row.idempotency_key, timeoutSeconds],
  );
  return rows[0]?.stale ?? false;
}
