import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { Pool } from "pg";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "../../../..");
export const CONTRACT_PATH = join(REPO_ROOT, "contracts/openapi/payment.v1.yaml");

function loadDotEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const line of readFileSync(join(REPO_ROOT, ".env"), "utf8").split("\n")) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const idx = line.indexOf("=");
      out[line.slice(0, idx)] = line.slice(idx + 1);
    }
  } catch {
    /* en CI, les variables viennent de l'environnement */
  }
  return out;
}

// Les tests écrivent pour de vrai : jamais dans la base de démo, dont le
// relais de l'outbox publie chaque commande sur Kafka. Ils tournent sur une
// copie jetable créée par `python market.py test-integration`.
function testDatabase(dotenv: Record<string, string>): string {
  const base = process.env.POSTGRES_DB ?? "market_test";
  if (base === (dotenv.POSTGRES_DB ?? "market")) {
    throw new Error(
      `Tests d'intégration refusés sur la base de démo « ${base} » : ` +
        "lancez `python market.py test-integration`.",
    );
  }
  return base;
}

export function configureTestEnv(): void {
  const dotenv = loadDotEnv();
  const password = process.env.PG_SVC_PAYMENTS_PASSWORD ?? dotenv.PG_SVC_PAYMENTS_PASSWORD ?? "";
  if (!password) {
    throw new Error(
      "PG_SVC_PAYMENTS_PASSWORD introuvable : lancez `python market.py env` avant les tests.",
    );
  }
  process.env.NODE_ENV = "test";
  process.env.POSTGRES_HOST = process.env.POSTGRES_HOST ?? "127.0.0.1";
  process.env.POSTGRES_PORT = process.env.POSTGRES_PORT ?? dotenv.POSTGRES_PORT ?? "5432";
  process.env.POSTGRES_DB = testDatabase(dotenv);
  process.env.PG_SVC_PAYMENTS_PASSWORD = password;
  process.env.OPENAPI_CONTRACT = CONTRACT_PATH;
  process.env.AUTH_DISABLED = process.env.AUTH_DISABLED ?? "true";
  process.env.LOG_LEVEL = "silent";
  process.env.EXPOSE_DOCS = "false";
  process.env.PAYMENT_LATENCY_MS = "0";
  process.env.PAYMENT_FAILURE_RATE = "0";
}

export async function buildTestApp(): Promise<FastifyInstance> {
  configureTestEnv();
  const { resetEnvCache } = await import("../../src/config/env.js");
  const { resetContractCache } = await import("../../src/config/contract.js");
  resetEnvCache();
  resetContractCache();
  const { buildApp } = await import("../../src/app.js");
  const app = await buildApp();
  await app.ready();
  return app;
}

// Rôle admin : svc_payments n'a pas le droit de supprimer un paiement, et c'est voulu.
export function adminPool(): Pool {
  const dotenv = loadDotEnv();
  return new Pool({
    host: process.env.POSTGRES_HOST ?? "127.0.0.1",
    port: Number(process.env.POSTGRES_PORT ?? dotenv.POSTGRES_PORT ?? 5432),
    database: testDatabase(dotenv),
    user: process.env.POSTGRES_USER ?? dotenv.POSTGRES_USER ?? "market_admin",
    password: process.env.POSTGRES_PASSWORD ?? dotenv.POSTGRES_PASSWORD ?? "",
    max: 2,
  });
}

export const TEST_ORDER_BASE = 995_000_000;
export const TEST_KEY_PREFIX = "test-payment-";

export function testOrderId(offset: number): number {
  return TEST_ORDER_BASE + offset;
}

export function testKey(suffix: string): string {
  return `${TEST_KEY_PREFIX}${suffix}`;
}

export async function cleanupTestData(pool: Pool): Promise<void> {
  await pool.query(`DELETE FROM payments.payments WHERE order_id >= $1 OR idempotency_key LIKE $2`, [
    TEST_ORDER_BASE,
    `${TEST_KEY_PREFIX}%`,
  ]);
}
