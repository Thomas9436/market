import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { OutboxRow } from "../entities/order.entity.js";

// L'événement est écrit DANS la transaction de la commande : si celle-ci est
// annulée, aucun événement n'est publié ; si Kafka est en panne, l'événement
// reste en attente et sera relayé plus tard. Rien ne se perd, rien n'est publié
// pour une commande qui n'existe pas.
export async function insertEvent(
  client: PoolClient,
  event: { aggregateId: string; eventType: string; payload: Record<string, unknown> },
): Promise<void> {
  await client.query(
    `INSERT INTO orders.outbox (aggregate_type, aggregate_id, event_type, payload)
          VALUES ('order', $1, $2, $3::jsonb)`,
    [event.aggregateId, event.eventType, JSON.stringify(event.payload)],
  );
}

/**
 * Verrouille un lot d'événements non publiés et les renvoie.
 *
 * `FOR UPDATE SKIP LOCKED` est le cœur du relais : si deux conteneurs
 * orders-service tournent en même temps, chacun saute les lignes que l'autre a
 * déjà prises. Aucun événement n'est publié deux fois par deux relais
 * concurrents, et aucun ne reste bloqué derrière un relais lent.
 *
 * `ORDER BY seq` garantit qu'on publie dans l'ordre d'écriture, y compris pour
 * deux événements écrits dans la même transaction (qui partagent `created_at`).
 */
export async function lockUnpublished(
  client: PoolClient,
  limit: number,
): Promise<OutboxRow[]> {
  const res = await client.query<OutboxRow>(
    `SELECT event_id, seq, aggregate_type, aggregate_id, event_type, payload, created_at, published_at
       FROM orders.outbox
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
    `UPDATE orders.outbox SET published_at = now() WHERE event_id = ANY($1::uuid[])`,
    [eventIds as string[]],
  );
}

/** Nombre d'événements encore en attente : exposé en métrique Prometheus. */
export async function countPending(): Promise<number> {
  const rows = await query<{ pending: string }>(
    `SELECT count(*)::text AS pending FROM orders.outbox WHERE published_at IS NULL`,
  );
  return Number(rows[0]?.pending ?? 0);
}
