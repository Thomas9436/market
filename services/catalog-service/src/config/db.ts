// PostgreSQL n'est utilisé QUE pour ops.app_logs : les produits sont dans
// MongoDB. Le rôle svc_catalog n'a d'ailleurs aucun autre droit (90_grants.sql).
import { Pool, type QueryResultRow } from "pg";
import { env } from "./env.js";
import { logger } from "./logger.js";
import { dbQueryErrors } from "./metrics.js";

let pool: Pool | undefined;

export function getPool(): Pool {
  if (pool) return pool;
  const e = env();
  pool = new Pool({
    host: e.POSTGRES_HOST,
    port: e.POSTGRES_PORT,
    database: e.POSTGRES_DB,
    user: e.PG_SVC_CATALOG_USER,
    password: e.PG_SVC_CATALOG_PASSWORD,
    max: e.PG_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    options: `-c search_path=ops,public -c statement_timeout=${e.PG_STATEMENT_TIMEOUT_MS}`,
    application_name: e.SERVICE_NAME,
  });

  pool.on("error", (err) => {
    dbQueryErrors.inc();
    logger().error({ err }, "Erreur du pool PostgreSQL (connexion inactive perdue)");
  });

  return pool;
}

export async function query<T extends QueryResultRow>(
  sql: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  try {
    const res = await getPool().query<T>(sql, params as unknown[]);
    return res.rows;
  } catch (err) {
    dbQueryErrors.inc();
    throw err;
  }
}

export async function pingDatabase(): Promise<{ latencyMs: number; poolIdle: number }> {
  const started = process.hrtime.bigint();
  await getPool().query("SELECT 1");
  const latencyMs = Number((process.hrtime.bigint() - started) / 1_000_000n);
  return { latencyMs, poolIdle: getPool().idleCount };
}

export async function closePool(): Promise<void> {
  if (!pool) return;
  await pool.end();
  pool = undefined;
}
