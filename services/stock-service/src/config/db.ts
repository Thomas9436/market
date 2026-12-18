import { Pool, type PoolClient, type QueryResultRow } from "pg";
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
    user: e.PG_SVC_INVENTORY_USER,
    password: e.PG_SVC_INVENTORY_PASSWORD,
    max: e.PG_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    // appliqué à chaque connexion du pool
    options: `-c search_path=inventory,public -c statement_timeout=${e.PG_STATEMENT_TIMEOUT_MS}`,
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

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  // Sortie du pool, la connexion n'a plus l'écouteur d'erreur du pool. Si
  // PostgreSQL la coupe pendant la transaction (`idle_in_transaction_session_timeout`
  // sous forte charge, redémarrage de la base), `pg` émet « error » sur le
  // client et, sans écouteur, Node ARRÊTE TOUT LE PROCESSUS. On journalise :
  // la requête en cours échoue normalement et la connexion est détruite.
  let perdue: Error | undefined;
  const surErreur = (err: Error): void => {
    perdue = err;
    dbQueryErrors.inc();
    logger().error({ err }, "Connexion PostgreSQL perdue pendant une transaction");
  };
  client.on("error", surErreur);
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      logger().error({ err: rollbackErr }, "ROLLBACK impossible");
    }
    dbQueryErrors.inc();
    throw err;
  } finally {
    client.off("error", surErreur);
    // Une connexion coupée ne retourne pas dans le pool : `release(err)` la détruit.
    client.release(perdue);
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
