import type { FastifyReply, FastifyRequest } from "fastify";
import { pingDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import { ServiceUnavailableError } from "../exceptions/errors.js";
import { publicJwks } from "../security/tokens.js";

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
    // Sans clé de signature, le service ne peut émettre aucun jeton : il n'est
    // pas prêt, même si la base répond.
    const jwks = await publicJwks();
    const kid = jwks.keys[0]?.kid as string | undefined;
    if (!kid) throw new ServiceUnavailableError("Clé de signature absente.", 30);
    await reply.code(200).send({
      status: "ready",
      checks: {
        postgres: { status: "up", latencyMs, poolIdle },
        signingKey: { status: "loaded", kid },
      },
    });
  } catch (err) {
    throw new ServiceUnavailableError(
      `PostgreSQL injoignable : ${(err as Error).message.slice(0, 120)}`,
      5,
    );
  }
}
