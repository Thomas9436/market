import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { Pool } from "pg";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "../../../..");
export const CONTRACT_PATH = join(REPO_ROOT, "contracts/openapi/auth.v1.yaml");

export const TEST_EMAIL_SUFFIX = "@auth-test.market.test";

export function loadDotEnv(): Record<string, string> {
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
  const password = process.env.PG_SVC_AUTH_PASSWORD ?? dotenv.PG_SVC_AUTH_PASSWORD ?? "";
  if (!password) {
    throw new Error("PG_SVC_AUTH_PASSWORD introuvable : lancez `python market.py env`.");
  }
  process.env.NODE_ENV = "test";
  process.env.POSTGRES_HOST = process.env.POSTGRES_HOST ?? "127.0.0.1";
  process.env.POSTGRES_PORT = process.env.POSTGRES_PORT ?? dotenv.POSTGRES_PORT ?? "5432";
  process.env.POSTGRES_DB = testDatabase(dotenv);
  process.env.PG_SVC_AUTH_PASSWORD = password;
  process.env.OPENAPI_CONTRACT = CONTRACT_PATH;
  process.env.JWT_PRIVATE_KEY_PATH = join(REPO_ROOT, "secrets/jwt/jwt-private.pem");
  process.env.JWT_PUBLIC_KEY_PATH = join(REPO_ROOT, "secrets/jwt/jwt-public.pem");
  process.env.LOG_LEVEL = "silent";
  process.env.EXPOSE_DOCS = "false";
  // Coût bcrypt réduit pour les tests : toujours du bcrypt (le CHECK de la base
  // l'exige), mais sans payer 250 ms par hachage.
  process.env.BCRYPT_ROUNDS = "10";
}

export async function buildTestApp(): Promise<FastifyInstance> {
  configureTestEnv();
  const { resetEnvCache } = await import("../../src/config/env.js");
  const { resetContractCache } = await import("../../src/config/contract.js");
  const { resetKeyCache } = await import("../../src/security/tokens.js");
  const { resetUnknownEmailAttempts } = await import("../../src/services/auth.service.js");
  resetEnvCache();
  resetContractCache();
  resetKeyCache();
  resetUnknownEmailAttempts();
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

export function demoPassword(key: string): string {
  const dotenv = loadDotEnv();
  const value = process.env[key] ?? dotenv[key];
  if (!value) throw new Error(`${key} introuvable dans .env`);
  return value;
}

// Les tests déverrouillent les comptes de démonstration qu'ils ont fait échouer :
// sans cela, un compte resterait bloqué 15 minutes pour la démo suivante.
export async function cleanupTestData(pool: Pool): Promise<void> {
  await pool.query(
    `DELETE FROM auth.refresh_tokens
      WHERE user_id IN (SELECT user_id FROM auth.users WHERE email LIKE $1)`,
    [`%${TEST_EMAIL_SUFFIX}`],
  );
  await pool.query(`DELETE FROM auth.users WHERE email LIKE $1`, [`%${TEST_EMAIL_SUFFIX}`]);
  await pool.query(
    `UPDATE auth.users SET failed_logins = 0, locked_until = NULL
      WHERE email LIKE '%@market.test' AND (failed_logins > 0 OR locked_until IS NOT NULL)`,
  );
  await pool.query(
    `DELETE FROM auth.refresh_tokens
      WHERE user_id IN (SELECT user_id FROM auth.users WHERE email LIKE '%@market.test')
        AND issued_at > now() - interval '1 hour'`,
  );
}
