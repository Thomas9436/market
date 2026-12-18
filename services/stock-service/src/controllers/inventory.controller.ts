import type { FastifyReply, FastifyRequest } from "fastify";
import type { CreateInventoryLineDto, UpdateInventoryDto } from "../dto/inventory.dto.js";
import { BadRequestError, PreconditionRequiredError } from "../exceptions/errors.js";
import * as stockService from "../services/stock.service.js";

// If-Match est déclaré « required: false » dans le contrat : sinon ajv rejette
// son absence en 400 avant que le 428 (RFC 6585) puisse être renvoyé.
function parseIfMatch(header: string | undefined): number {
  if (header === undefined || header.trim() === "") throw new PreconditionRequiredError();
  const cleaned = header.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
  const version = Number(cleaned);
  if (!Number.isInteger(version) || version < 0) {
    throw new BadRequestError(`En-tête If-Match invalide : « ${header} » n'est pas une version.`);
  }
  return version;
}

export async function getInventory(
  request: FastifyRequest<{ Params: { productId: number } }>,
  reply: FastifyReply,
): Promise<void> {
  const inventory = await stockService.getProductInventory(request.params.productId);
  const single = inventory.warehouses.length === 1 ? inventory.warehouses[0] : undefined;
  if (single) reply.header("ETag", String(single.version));
  await reply.code(200).send(inventory);
}

export async function listLowStock(
  request: FastifyRequest<{ Querystring: { limit?: number; warehouseId?: number } }>,
  reply: FastifyReply,
): Promise<void> {
  const items = await stockService.listLowStock(
    request.query.limit ?? 50,
    request.query.warehouseId,
  );
  await reply.code(200).send({ items });
}

export async function createInventoryLine(
  request: FastifyRequest<{ Body: CreateInventoryLineDto }>,
  reply: FastifyReply,
): Promise<void> {
  const { line, created } = await stockService.createInventoryLine(request.body);
  await reply.code(created ? 201 : 200).send(line);
}

export async function updateInventory(
  request: FastifyRequest<{ Params: { productId: number }; Body: UpdateInventoryDto }>,
  reply: FastifyReply,
): Promise<void> {
  const expectedVersion = parseIfMatch(request.headers["if-match"]);
  const line = await stockService.adjustInventory(
    request.params.productId,
    expectedVersion,
    request.body,
  );
  reply.header("ETag", String(line.version));
  await reply.code(200).send(line);
}

export async function deleteInventoryLine(
  request: FastifyRequest<{ Params: { productId: number } }>,
  reply: FastifyReply,
): Promise<void> {
  await stockService.deleteInventory(request.params.productId);
  await reply.code(204).send();
}
