import { randomUUID } from "node:crypto";
import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { paymentOutcomes } from "../config/metrics.js";
import type { CreatePaymentDto, PaymentDto, PaymentListDto } from "../dto/payment.dto.js";
import type { PaymentRow, PaymentStatus } from "../entities/payment.entity.js";
import {
  IdempotencyKeyReuseError,
  InvalidStateError,
  NotFoundError,
  RequestInProgressError,
  ServiceUnavailableError,
} from "../exceptions/errors.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import {
  expirePending,
  findById,
  findByIdempotencyKey,
  insertPending,
  lockById,
  markAuthorized,
  markRefused,
  markRefunded,
  search,
  toPaymentDto,
} from "../repositories/payment.repository.js";

// Le corps est haché pour détecter un rejeu avec un contenu différent.
function fingerprint(input: CreatePaymentDto): string {
  return [input.orderId, input.amountCents, input.method, input.cardLast4 ?? ""].join("|");
}

function sameRequest(row: PaymentRow, input: CreatePaymentDto): boolean {
  return (
    Number(row.order_id) === input.orderId &&
    row.amount_cents === input.amountCents &&
    row.method === input.method &&
    (row.card_last4 ?? "") === (input.cardLast4 ?? "")
  );
}

async function simulateProvider(): Promise<void> {
  const e = env();
  if (e.PAYMENT_LATENCY_MS > 0) {
    await new Promise((resolve) => setTimeout(resolve, e.PAYMENT_LATENCY_MS));
  }
  if (e.PAYMENT_FAILURE_RATE > 0 && Math.random() < e.PAYMENT_FAILURE_RATE) {
    throw new ServiceUnavailableError("Le prestataire n'a pas répondu dans le délai imparti.", 3);
  }
}

export async function createPayment(
  input: CreatePaymentDto,
  idempotencyKey: string,
): Promise<{ payment: PaymentDto; replayed: boolean }> {
  const e = env();

  const existing = await findByIdempotencyKey(idempotencyKey);
  if (existing) {
    if (!sameRequest(existing, input)) throw new IdempotencyKeyReuseError();
    if (existing.status === "PENDING") {
      // Tentative abandonnée (processus tué) : on libère la clé, sinon elle
      // resterait bloquée indéfiniment.
      const expired = await withTransaction((client) =>
        expirePending(client, idempotencyKey, e.PAYMENT_PENDING_TIMEOUT_S),
      );
      if (!expired) throw new RequestInProgressError();
      throw new InvalidStateError(
        "La tentative précédente portant cette clé a été abandonnée : utilisez une nouvelle Idempotency-Key.",
        { idempotencyKey },
      );
    }
    paymentOutcomes.inc({ outcome: "replayed" });
    return { payment: toPaymentDto(existing), replayed: true };
  }

  // La ligne PENDING réserve la clé d'idempotence avant tout appel au
  // prestataire : deux requêtes simultanées ne peuvent pas débiter deux fois.
  const pending = await withTransaction((client) =>
    insertPending(client, {
      orderId: input.orderId,
      amountCents: input.amountCents,
      method: input.method,
      cardLast4: input.cardLast4 ?? null,
      idempotencyKey,
    }),
  );
  if (!pending) {
    const concurrent = await findByIdempotencyKey(idempotencyKey);
    if (concurrent && concurrent.status === "PENDING") throw new RequestInProgressError();
    if (concurrent && !sameRequest(concurrent, input)) throw new IdempotencyKeyReuseError();
    if (concurrent) {
      paymentOutcomes.inc({ outcome: "replayed" });
      return { payment: toPaymentDto(concurrent), replayed: true };
    }
    throw new RequestInProgressError();
  }

  const { riskScore } = await import("./risk.js");
  const score = riskScore(input.orderId, input.amountCents, input.method);

  let refusal: string | undefined;
  if (input.amountCents > e.PAYMENT_MAX_AMOUNT_CENTS) refusal = "amount_above_limit";
  else if (score >= e.PAYMENT_RISK_THRESHOLD) refusal = "risk_too_high";

  if (!refusal) {
    try {
      await simulateProvider();
    } catch (err) {
      // Panne technique : la tentative reste PENDING et sera libérée après
      // PAYMENT_PENDING_TIMEOUT_S. Le service Commandes rejoue avec la même clé.
      await writeAppLog({
        level: "ERROR",
        event: "payment.provider_unavailable",
        message: "Prestataire de paiement indisponible",
        attributes: { orderId: input.orderId, paymentId: pending.payment_id },
      });
      paymentOutcomes.inc({ outcome: "provider_error" });
      throw err;
    }
  }

  const row = await withTransaction(async (client) =>
    refusal
      ? markRefused(client, pending.payment_id, refusal, score)
      : markAuthorized(client, pending.payment_id, `PSP-${randomUUID().slice(0, 18)}`, score),
  );

  paymentOutcomes.inc({ outcome: refusal ? "refused" : "authorized" });
  await writeAppLog({
    level: refusal ? "WARN" : "INFO",
    event: refusal ? "payment.refused" : "payment.authorized",
    message: refusal
      ? `Paiement refusé (${refusal}) pour la commande ${input.orderId}.`
      : `Paiement autorisé pour la commande ${input.orderId}.`,
    attributes: {
      orderId: input.orderId,
      paymentId: row.payment_id,
      amountCents: input.amountCents,
      riskScore: score,
      fingerprint: fingerprint(input),
    },
  });
  return { payment: toPaymentDto(row), replayed: false };
}

export async function getPayment(paymentId: string): Promise<PaymentDto> {
  const row = await findById(paymentId);
  if (!row) throw new NotFoundError(`Paiement ${paymentId} inconnu.`);
  return toPaymentDto(row);
}

export async function listPayments(filters: {
  orderId?: number;
  status?: PaymentStatus;
  limit: number;
  offset: number;
}): Promise<PaymentListDto> {
  const { rows, total } = await search(filters);
  return { items: rows.map(toPaymentDto), total, limit: filters.limit, offset: filters.offset };
}

export async function refundPayment(paymentId: string, reason?: string): Promise<PaymentDto> {
  const row = await withTransaction(async (client) => {
    const current = await lockById(client, paymentId);
    if (!current) throw new NotFoundError(`Paiement ${paymentId} inconnu.`);
    if (current.status === "REFUNDED") return current;
    if (current.status !== "AUTHORIZED") {
      throw new InvalidStateError(`Un paiement ${current.status} ne peut pas être remboursé.`, {
        currentStatus: current.status,
      });
    }
    const refunded = await markRefunded(client, paymentId);
    return refunded ?? current;
  });

  paymentOutcomes.inc({ outcome: "refunded" });
  await writeAppLog({
    level: "INFO",
    event: "payment.refunded",
    message: `Paiement ${paymentId} remboursé${reason ? ` (${reason})` : ""}.`,
    attributes: { paymentId, reason: reason ?? null },
  });
  return toPaymentDto(row);
}
