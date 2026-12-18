import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { PaymentDto } from "../dto/payment.dto.js";
import type { PaymentRow, PaymentStatus } from "../entities/payment.entity.js";

const COLUMNS = `payment_id, order_id, amount_cents, currency, method, status, failure_reason,
                 idempotency_key, provider_ref, card_last4, risk_score,
                 created_at, processed_at, refunded_at`;

export function toPaymentDto(row: PaymentRow): PaymentDto {
  return {
    paymentId: row.payment_id,
    orderId: Number(row.order_id),
    amountCents: row.amount_cents,
    currency: "EUR",
    method: row.method,
    status: row.status,
    failureReason: row.failure_reason,
    providerRef: row.provider_ref,
    cardLast4: row.card_last4,
    riskScore: row.risk_score === null ? null : Number(row.risk_score),
    createdAt: row.created_at.toISOString(),
    processedAt: row.processed_at?.toISOString() ?? null,
    refundedAt: row.refunded_at?.toISOString() ?? null,
  };
}

export async function findByIdempotencyKey(key: string): Promise<PaymentRow | undefined> {
  const rows = await query<PaymentRow>(
    `SELECT ${COLUMNS} FROM payments.payments WHERE idempotency_key = $1`,
    [key],
  );
  return rows[0];
}

export async function findById(paymentId: string): Promise<PaymentRow | undefined> {
  const rows = await query<PaymentRow>(
    `SELECT ${COLUMNS} FROM payments.payments WHERE payment_id = $1`,
    [paymentId],
  );
  return rows[0];
}

export async function search(filters: {
  orderId?: number;
  status?: PaymentStatus;
  limit: number;
  offset: number;
}): Promise<{ rows: PaymentRow[]; total: number }> {
  const where = `($1::bigint IS NULL OR order_id = $1)
             AND ($2::payments.payment_status IS NULL OR status = $2)`;
  const params = [filters.orderId ?? null, filters.status ?? null];
  const [rows, counted] = await Promise.all([
    query<PaymentRow>(
      `SELECT ${COLUMNS} FROM payments.payments
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT $3 OFFSET $4`,
      [...params, filters.limit, filters.offset],
    ),
    query<{ n: string }>(
      `SELECT count(*)::text AS n FROM payments.payments WHERE ${where}`,
      params,
    ),
  ]);
  return { rows, total: Number(counted[0]?.n ?? 0) };
}

// Réserve la clé d'idempotence AVANT d'encaisser : la colonne UNIQUE
// idempotency_key fait que deux requêtes simultanées ne peuvent pas créer deux
// paiements. Renvoie undefined si la clé est déjà prise.
export async function insertPending(
  client: PoolClient,
  p: {
    orderId: number;
    amountCents: number;
    method: string;
    cardLast4: string | null;
    idempotencyKey: string;
  },
): Promise<PaymentRow | undefined> {
  const res = await client.query<PaymentRow>(
    `INSERT INTO payments.payments (order_id, amount_cents, method, card_last4, idempotency_key, status)
          VALUES ($1, $2, $3, $4, $5, 'PENDING')
     ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING ${COLUMNS}`,
    [p.orderId, p.amountCents, p.method, p.cardLast4, p.idempotencyKey],
  );
  return res.rows[0];
}

export async function markAuthorized(
  client: PoolClient,
  paymentId: string,
  providerRef: string,
  riskScore: number,
): Promise<PaymentRow> {
  const res = await client.query<PaymentRow>(
    `UPDATE payments.payments
        SET status = 'AUTHORIZED', provider_ref = $2, risk_score = $3, processed_at = now()
      WHERE payment_id = $1 AND status = 'PENDING'
      RETURNING ${COLUMNS}`,
    [paymentId, providerRef, riskScore],
  );
  return res.rows[0]!;
}

// La base impose : status REFUSED <=> failure_reason renseignée.
export async function markRefused(
  client: PoolClient,
  paymentId: string,
  reason: string,
  riskScore: number,
): Promise<PaymentRow> {
  const res = await client.query<PaymentRow>(
    `UPDATE payments.payments
        SET status = 'REFUSED', failure_reason = $2, risk_score = $3, processed_at = now()
      WHERE payment_id = $1 AND status = 'PENDING'
      RETURNING ${COLUMNS}`,
    [paymentId, reason, riskScore],
  );
  return res.rows[0]!;
}

export async function markRefunded(client: PoolClient, paymentId: string): Promise<PaymentRow | undefined> {
  const res = await client.query<PaymentRow>(
    `UPDATE payments.payments
        SET status = 'REFUNDED', refunded_at = now()
      WHERE payment_id = $1 AND status = 'AUTHORIZED'
      RETURNING ${COLUMNS}`,
    [paymentId],
  );
  return res.rows[0];
}

// Une tentative PENDING abandonnée (service tué en plein paiement) garderait la
// clé d'idempotence prise pour toujours : au-delà du délai, on la libère.
export async function expirePending(
  client: PoolClient,
  idempotencyKey: string,
  timeoutSeconds: number,
): Promise<boolean> {
  const res = await client.query(
    `UPDATE payments.payments
        SET status = 'REFUSED', failure_reason = 'abandoned', processed_at = now()
      WHERE idempotency_key = $1
        AND status = 'PENDING'
        AND created_at < now() - make_interval(secs => $2)`,
    [idempotencyKey, timeoutSeconds],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function lockById(client: PoolClient, paymentId: string): Promise<PaymentRow | undefined> {
  const res = await client.query<PaymentRow>(
    `SELECT ${COLUMNS} FROM payments.payments WHERE payment_id = $1 FOR UPDATE`,
    [paymentId],
  );
  return res.rows[0];
}
