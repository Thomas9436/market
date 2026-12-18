import type { FastifyReply, FastifyRequest } from "fastify";
import { pingDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import { ServiceUnavailableError } from "../exceptions/errors.js";
import { authCircuitState } from "../clients/authClient.js";
import { paymentCircuitState } from "../clients/paymentClient.js";
import { stockCircuitState } from "../clients/stockClient.js";

const startedAt = Date.now();

// /health ne touche pas la base : un PostgreSQL lent ne doit pas faire
// redémarrer en boucle un service sain. La disponibilité réelle est sur /ready.
export async function getHealth(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const e = env();
  await reply.code(200).send({
    status: "ok",
    service: e.SERVICE_NAME,
    version: e.SERVICE_VERSION,
    uptimeS: Math.floor((Date.now() - startedAt) / 1000),
  });
}

export async function getReady(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    const { latencyMs, poolIdle } = await pingDatabase();
    // Un circuit ouvert est une information, pas un échec de disponibilité : le
    // service répond toujours, avec un 503 ciblé sur la route concernée.
    await reply.code(200).send({
      status: "ready",
      checks: {
        postgres: { status: "up", latencyMs, poolIdle },
        circuits: {
          stock: stockCircuitState(),
          payment: paymentCircuitState(),
          auth: authCircuitState(),
        },
      },
    });
  } catch (err) {
    throw new ServiceUnavailableError(
      `PostgreSQL injoignable : ${(err as Error).message.slice(0, 120)}`,
      5,
    );
  }
}
