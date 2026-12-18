import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { Pool } from "pg";
import { startDoubles, type Doubles } from "./doubles.js";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "../../../..");
export const CONTRACT_PATH = join(REPO_ROOT, "contracts/openapi/orders.v1.yaml");
export const CATALOG_FILE = join(REPO_ROOT, "data/seed/catalog_products.json");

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

export function configureTestEnv(doubles: Doubles): void {
  const dotenv = loadDotEnv();
  const password = process.env.PG_SVC_ORDERS_PASSWORD ?? dotenv.PG_SVC_ORDERS_PASSWORD ?? "";
  if (!password) {
    throw new Error("PG_SVC_ORDERS_PASSWORD introuvable : lancez `python market.py env`.");
  }
  process.env.NODE_ENV = "test";
  process.env.POSTGRES_HOST = process.env.POSTGRES_HOST ?? "127.0.0.1";
  process.env.POSTGRES_PORT = process.env.POSTGRES_PORT ?? dotenv.POSTGRES_PORT ?? "5432";
  process.env.POSTGRES_DB = testDatabase(dotenv);
  process.env.PG_SVC_ORDERS_PASSWORD = password;
  process.env.OPENAPI_CONTRACT = CONTRACT_PATH;
  process.env.CATALOG_MODE = "stub";
  process.env.CATALOG_SEED_FILE = CATALOG_FILE;
  process.env.AUTH_SERVICE_URL = doubles.url;
  process.env.STOCK_SERVICE_URL = doubles.url;
  process.env.PAYMENT_SERVICE_URL = doubles.url;
  process.env.SVC_CLIENT_SECRET = "secret-de-test-assez-long";
  process.env.AUTH_DISABLED = process.env.AUTH_DISABLED ?? "true";
  process.env.LOG_LEVEL = "silent";
  process.env.EXPOSE_DOCS = "false";
  // Circuit volontairement nerveux : 2 échecs suffisent à l'ouvrir, et il se
  // referme vite, pour que le test reste court.
  process.env.HTTP_TIMEOUT_MS = "1500";
  process.env.HTTP_RETRIES = "1";
  process.env.HTTP_RETRY_BASE_MS = "20";
  process.env.CIRCUIT_VOLUME_THRESHOLD = "2";
  process.env.CIRCUIT_ERROR_THRESHOLD_PCT = "50";
  process.env.CIRCUIT_RESET_TIMEOUT_MS = "1000";
}

export async function buildTestApp(): Promise<{ app: FastifyInstance; doubles: Doubles }> {
  const doubles = await startDoubles();
  configureTestEnv(doubles);

  const { resetEnvCache } = await import("../../src/config/env.js");
  const { resetContractCache } = await import("../../src/config/contract.js");
  const { resetCatalogClient } = await import("../../src/clients/catalogClient.js");
  const { resetAuthClient } = await import("../../src/clients/authClient.js");
  const { resetStockClient } = await import("../../src/clients/stockClient.js");
  const { resetPaymentClient } = await import("../../src/clients/paymentClient.js");
  resetEnvCache();
  resetContractCache();
  resetCatalogClient();
  resetAuthClient();
  resetStockClient();
  resetPaymentClient();

  const { buildApp } = await import("../../src/app.js");
  const app = await buildApp();
  await app.ready();
  return { app, doubles };
}

export function adminPool(): Pool {
  const dotenv = loadDotEnv();
  return new Pool({
    host: process.env.POSTGRES_HOST ?? "127.0.0.1",
    port: Number(process.env.POSTGRES_PORT ?? dotenv.POSTGRES_PORT ?? 5432),
    database: testDatabase(dotenv),
    user: process.env.POSTGRES_POOL_USER ?? dotenv.POSTGRES_USER ?? "market_admin",
    password: process.env.POSTGRES_PASSWORD ?? dotenv.POSTGRES_PASSWORD ?? "",
    max: 2,
  });
}

export const TEST_KEY_PREFIX = "test-order-";

export function testKey(suffix: string): string {
  return `${TEST_KEY_PREFIX}${suffix}`;
}

// Le ménage ne supprime QUE les clés d'idempotence, pour que la suite puisse
// rejouer les mêmes clés. Les commandes de test, elles, RESTENT en base — mais
// dans la copie jetable `market_test`, supprimée à la fin de la commande
// `python market.py test-integration`. Le raisonnement ci-dessous explique
// pourquoi elles ne pouvaient pas être effacées quand les tests visaient la
// base de démo.
//
// Pourquoi : une commande créée ici est écrite avec sa ligne d'outbox dans la
// même transaction (ADR-006), et le relais du conteneur `orders-service`
// publie `order_created` sur Kafka dans la seconde. Supprimer ensuite la
// commande en base laisse l'événement dans le topic : le relevé horaire du
// flux compte alors une commande que PostgreSQL ne connaît plus, et le
// rapprochement d'`orders_stream_overview.py` arrête le job à juste titre
// (ADR-013). Un événement publié ne se rattrape pas ; une commande ne
// s'efface donc pas. Quelques dizaines de lignes de test parmi 120 000
// commandes ne gênent aucune assertion (les tests cherchent LEUR référence).
export async function cleanupTestData(pool: Pool): Promise<void> {
  await pool.query(`DELETE FROM orders.idempotency_keys WHERE idempotency_key LIKE $1`, [
    `${TEST_KEY_PREFIX}%`,
  ]);
}
