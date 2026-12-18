import type { FastifyReply, FastifyRequest } from "fastify";
import type { CreatePaymentDto } from "../dto/payment.dto.js";
import type { PaymentStatus } from "../entities/payment.entity.js";
import { IdempotencyKeyMissingError } from "../exceptions/errors.js";
import * as paymentService from "../services/payment.service.js";

// L'en-tête est déclaré « required: false » dans le contrat pour que son absence
// donne 400 avec un type d'erreur propre plutôt qu'une erreur de validation.
function requireIdempotencyKey(header: string | string[] | undefined, route: string): string {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || value.trim().length < 8) throw new IdempotencyKeyMissingError(route);
  return value.trim();
}

export async function createPayment(
  request: FastifyRequest<{ Body: CreatePaymentDto }>,
  reply: FastifyReply,
): Promise<void> {
  const key = requireIdempotencyKey(request.headers["idempotency-key"], "POST /v1/payments");
  const { payment, replayed } = await paymentService.createPayment(request.body, key);
  if (!replayed) reply.header("Location", `/v1/payments/${payment.paymentId}`);
  await reply.code(replayed ? 200 : 201).send(payment);
}

export async function getPayment(
  request: FastifyRequest<{ Params: { paymentId: string } }>,
  reply: FastifyReply,
): Promise<void> {
  await reply.code(200).send(await paymentService.getPayment(request.params.paymentId));
}

export async function listPayments(
  request: FastifyRequest<{
    Querystring: { orderId?: number; status?: PaymentStatus; limit?: number; offset?: number };
  }>,
  reply: FastifyReply,
): Promise<void> {
  const { orderId, status, limit, offset } = request.query;
  await reply.code(200).send(
    await paymentService.listPayments({
      orderId,
      status,
      limit: limit ?? 50,
      offset: offset ?? 0,
    }),
  );
}

export async function refundPayment(
  request: FastifyRequest<{ Params: { paymentId: string }; Body?: { reason?: string } }>,
  reply: FastifyReply,
): Promise<void> {
  const payment = await paymentService.refundPayment(
    request.params.paymentId,
    request.body?.reason,
  );
  await reply.code(200).send(payment);
}
