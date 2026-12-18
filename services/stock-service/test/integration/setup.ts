import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { Pool } from "pg";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "../../../..");
export const CONTRACT_PATH = join(REPO_ROOT, "contracts/openapi/stock.v1.yaml");

function loadDotEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const line of readFileSync(join(REPO_ROOT, ".env"), "utf8").split("\n")) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const idx = line.indexOf("=");
      out[line.slice(0, idx)] = line.slice(idx + 1);
    }
  } catch {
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
  const password =
    process.env.PG_SVC_INVENTORY_PASSWORD ?? dotenv.PG_SVC_INVENTORY_PASSWORD ?? "";
  if (!password) {
    throw new Error(
      "PG_SVC_INVENTORY_PASSWORD introuvable : lancez `python market.py env` " +
        "(ou exportez la variable) avant les tests d'intégration.",
    );
  }
  process.env.NODE_ENV = "test";
  process.env.POSTGRES_HOST = process.env.POSTGRES_HOST ?? "127.0.0.1";
  process.env.POSTGRES_PORT = process.env.POSTGRES_PORT ?? dotenv.POSTGRES_PORT ?? "5432";
  process.env.POSTGRES_DB = testDatabase(dotenv);
  process.env.PG_SVC_INVENTORY_PASSWORD = password;
  process.env.OPENAPI_CONTRACT = CONTRACT_PATH;
  process.env.AUTH_DISABLED = process.env.AUTH_DISABLED ?? "true";
  process.env.LOG_LEVEL = "silent";
  process.env.EXPOSE_DOCS = "false";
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

export function testOrderId(offset: number): number {
  return TEST_ORDER_BASE + offset;
}

// Recalcule `reserved` au lieu de le décrémenter : certains tests remettent
// délibérément la colonne à 0, et une soustraction la ferait passer sous zéro
// (CHECK reserved >= 0). Sans ce recalcul, l'invariant 8 de verify.sql casse.
export async function cleanupTestData(pool: Pool): Promise<void> {
  await pool.query(`DELETE FROM inventory.reservations WHERE order_id >= $1`, [TEST_ORDER_BASE]);
  await pool.query(`DELETE FROM inventory.stock_movements WHERE reference LIKE 'test:%'`);
  await pool.query(`DELETE FROM inventory.stock_movements WHERE product_id BETWEEN 99900 AND 99999`);
  await pool.query(`DELETE FROM inventory.stock WHERE product_id BETWEEN 99900 AND 99999`);

  await pool.query(
    `UPDATE inventory.stock s
        SET reserved = vrai.q
       FROM (SELECT st.product_id,
                    st.warehouse_id,
                    (SELECT COALESCE(sum(r.quantity), 0)
                       FROM inventory.reservations r
                      WHERE r.product_id = st.product_id
                        AND r.warehouse_id = st.warehouse_id
                        AND r.status = 'RESERVED') AS q
               FROM inventory.stock st) AS vrai
      WHERE s.product_id = vrai.product_id
        AND s.warehouse_id = vrai.warehouse_id
        AND s.reserved <> vrai.q`,
  );
}

export async function assertStockInvariant(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ product_id: number; warehouse_id: number; reserved: number; attendu: string }>(
    `SELECT s.product_id, s.warehouse_id, s.reserved, COALESCE(r.q, 0)::text AS attendu
       FROM inventory.stock s
       LEFT JOIN (SELECT product_id, warehouse_id, sum(quantity) q
                    FROM inventory.reservations WHERE status = 'RESERVED' GROUP BY 1, 2) r
         USING (product_id, warehouse_id)
      WHERE s.reserved <> COALESCE(r.q, 0)`,
  );
  if (rows.length > 0) {
    throw new Error(
      "Les tests ont laissé la base incohérente (stock.reserved ≠ somme des réservations RESERVED) : " +
        rows
          .map((r) => `${r.product_id}/${r.warehouse_id} reserved=${r.reserved} attendu=${r.attendu}`)
          .join(", "),
    );
  }
}
