import type { FastifyReply, FastifyRequest } from "fastify";
import * as warehouseService from "../services/warehouse.service.js";

export async function listWarehouses(
  request: FastifyRequest<{ Querystring: { saturatedOnly?: boolean } }>,
  reply: FastifyReply,
): Promise<void> {
  const items = await warehouseService.listWarehouses(request.query.saturatedOnly ?? false);
  await reply.code(200).send({ items });
}
