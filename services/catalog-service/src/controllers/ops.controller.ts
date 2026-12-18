import type { FastifyReply, FastifyRequest } from "fastify";
import { pingDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import { pingMongo } from "../config/mongo.js";
import { ServiceUnavailableError } from "../exceptions/errors.js";

const startedAt = Date.now();

// Sondes REST en plus du champ GraphQL `health` : Docker, Traefik et Prometheus
// interrogent une URL, pas une requête GraphQL.
// /health ne touche à aucune base : une base lente ne doit pas faire redémarrer
// en boucle un service sain. La disponibilité réelle est sur /ready.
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
  const checks: Record<string, unknown> = {};
  try {
    const { latencyMs } = await pingMongo();
    checks.mongodb = { status: "up", latencyMs };
  } catch (err) {
    throw new ServiceUnavailableError(
      `MongoDB injoignable : ${(err as Error).message.slice(0, 120)}`,
      5,
    );
  }
  try {
    const { latencyMs, poolIdle } = await pingDatabase();
    checks.postgres = { status: "up", latencyMs, poolIdle };
  } catch (err) {
    // PostgreSQL ne sert qu'aux journaux : le catalogue reste utilisable.
    checks.postgres = { status: "degraded", detail: (err as Error).message.slice(0, 120) };
  }
  await reply.code(200).send({ status: "ready", checks });
}
