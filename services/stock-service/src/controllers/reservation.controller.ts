import type { FastifyReply, FastifyRequest } from "fastify";
import type { CreateReservationDto } from "../dto/inventory.dto.js";
import * as reservationService from "../services/reservation.service.js";

export async function createReservation(
  request: FastifyRequest<{ Body: CreateReservationDto }>,
  reply: FastifyReply,
): Promise<void> {
  const { set, replayed } = await reservationService.reserve(request.body);
  await reply.code(replayed ? 200 : 201).send(set);
}

export async function releaseReservation(
  request: FastifyRequest<{ Params: { orderId: number }; Body?: { reason?: string } }>,
  reply: FastifyReply,
): Promise<void> {
  const set = await reservationService.release(request.params.orderId, request.body?.reason);
  await reply.code(200).send(set);
}

export async function consumeReservation(
  request: FastifyRequest<{ Params: { orderId: number } }>,
  reply: FastifyReply,
): Promise<void> {
  const set = await reservationService.consume(request.params.orderId);
  await reply.code(200).send(set);
}
