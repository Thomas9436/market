import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { OutboxRow } from "../entities/inventory.entity.js";

/**
 * Écrit un événement de stock DANS la transaction qui vient de bouger le stock.
 *
 * Si cette transaction est annulée (verrou optimiste perdu, contrainte violée),
 * aucun événement n'est publié : il n'existe pas d'événement pour un mouvement
 * qui n'a pas eu lieu. Si Kafka est en panne, l'événement attend en base et
 * part plus tard. Même motif que `orders.outbox` (ADR-006).
 *
 * `aggregateId` est le **warehouse_id** : c'est la clé de partition déclarée
 * par contracts/events/stock_changed.json.
 */
export async function insertEvent(
  client: PoolClient,
  event: { aggregateId: number; eventType: string; payload: Record<string, unknown> },
): Promise<void> {
  await client.query(
    `INSERT INTO inventory.outbox (aggregate_type, aggregate_id, event_type, payload)
          VALUES ('stock', $1, $2, $3::jsonb)`,
    [event.aggregateId, event.eventType, JSON.stringify(event.payload)],
  );
}

/**
 * Verrouille un lot d'événements non publiés et les renvoie.
 *
 * `FOR UPDATE SKIP LOCKED` : si deux conteneurs stock-service tournent, chacun
 * saute les lignes que l'autre a prises — aucun doublon, aucun blocage derrière
 * un relais lent. `ORDER BY seq` publie dans l'ordre d'écriture, y compris pour
 * deux mouvements de la même transaction (qui partagent `created_at`).
 */
export async function lockUnpublished(client: PoolClient, limit: number): Promise<OutboxRow[]> {
  const res = await client.query<OutboxRow>(
    `SELECT event_id, seq, aggregate_type, aggregate_id, event_type, payload, created_at, published_at
       FROM inventory.outbox
      WHERE published_at IS NULL
      ORDER BY seq
      LIMIT $1
      FOR UPDATE SKIP LOCKED`,
    [limit],
  );
  return res.rows;
}

/** Marque les événements comme publiés, dans la même transaction que le verrou. */
export async function markPublished(
  client: PoolClient,
  eventIds: readonly string[],
): Promise<void> {
  if (eventIds.length === 0) return;
  await client.query(
    `UPDATE inventory.outbox SET published_at = now() WHERE event_id = ANY($1::uuid[])`,
    [eventIds as string[]],
  );
}

/** Nombre d'événements encore en attente : exposé en métrique Prometheus. */
export async function countPending(): Promise<number> {
  const rows = await query<{ pending: string }>(
    `SELECT count(*)::text AS pending FROM inventory.outbox WHERE published_at IS NULL`,
  );
  return Number(rows[0]?.pending ?? 0);
}
