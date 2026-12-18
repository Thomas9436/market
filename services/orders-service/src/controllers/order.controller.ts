import type { FastifyReply, FastifyRequest } from "fastify";
import type { CreateOrderDto } from "../dto/order.dto.js";
import type { OrderStatus } from "../entities/order.entity.js";
import { IdempotencyKeyMissingError } from "../exceptions/errors.js";
import * as orderService from "../services/order.service.js";

// Déclaré « required: false » dans le contrat : les en-têtes HTTP arrivent en
// minuscules, un champ requis nommé Idempotency-Key ne serait jamais trouvé.
function requireIdempotencyKey(header: string | string[] | undefined, route: string): string {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || value.trim().length < 8) throw new IdempotencyKeyMissingError(route);
  return value.trim();
}

export async function createOrder(
  request: FastifyRequest<{ Body: CreateOrderDto }>,
  reply: FastifyReply,
): Promise<void> {
  const key = requireIdempotencyKey(request.headers["idempotency-key"], "POST /v1/orders");
  const { order, replayed } = await orderService.createOrder(request.body, key);
  if (!replayed) reply.header("Location", `/v1/orders/${order.orderRef}`);
  await reply.code(replayed ? 200 : 201).send(order);
}

export async function listOrders(
  request: FastifyRequest<{
    Querystring: {
      status?: OrderStatus;
      customerRef?: string;
      customerEmail?: string;
      from?: string;
      to?: string;
      limit?: number;
      offset?: number;
    };
  }>,
  reply: FastifyReply,
): Promise<void> {
  const { status, customerRef, customerEmail, from, to, limit, offset } = request.query;
  await reply.code(200).send(
    await orderService.listOrders({
      status,
      customerRef,
      customerEmail,
      from,
      to,
      limit: limit ?? 20,
      offset: offset ?? 0,
    }),
  );
}

export async function getOrder(
  request: FastifyRequest<{ Params: { orderRef: string } }>,
  reply: FastifyReply,
): Promise<void> {
  await reply.code(200).send(await orderService.getOrder(request.params.orderRef));
}
