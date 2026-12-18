import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { MongoClient } from "mongodb";
import { Pool } from "pg";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "../../../..");
export const CONTRACT_PATH = join(REPO_ROOT, "contracts/graphql/catalog.graphql");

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
  const mongoPassword =
    process.env.MONGO_SVC_CATALOG_PASSWORD ?? dotenv.MONGO_SVC_CATALOG_PASSWORD ?? "";
  const pgPassword = process.env.PG_SVC_CATALOG_PASSWORD ?? dotenv.PG_SVC_CATALOG_PASSWORD ?? "";
  if (!mongoPassword || !pgPassword) {
    throw new Error(
      "MONGO_SVC_CATALOG_PASSWORD / PG_SVC_CATALOG_PASSWORD introuvables : lancez " +
        "`python market.py env` avant les tests d'intégration.",
    );
  }
  process.env.NODE_ENV = "test";
  process.env.MONGO_HOST = process.env.MONGO_HOST ?? "127.0.0.1";
  process.env.MONGO_PORT = process.env.MONGO_PORT ?? dotenv.MONGO_PORT ?? "27017";
  process.env.MONGO_DB = process.env.MONGO_DB ?? dotenv.MONGO_DB ?? "catalog";
  process.env.MONGO_SVC_CATALOG_PASSWORD = mongoPassword;
  process.env.POSTGRES_HOST = process.env.POSTGRES_HOST ?? "127.0.0.1";
  process.env.POSTGRES_PORT = process.env.POSTGRES_PORT ?? dotenv.POSTGRES_PORT ?? "5432";
  process.env.POSTGRES_DB = testDatabase(dotenv);
  process.env.PG_SVC_CATALOG_PASSWORD = pgPassword;
  process.env.GRAPHQL_SCHEMA = CONTRACT_PATH;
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

// Les produits de test utilisent la plage 99900-99999 : jamais ceux du seed
// (300 produits, identifiants 1 à 300).
export const TEST_ID_MIN = 99900;
export const TEST_ID_MAX = 99999;
export const TEST_SKU_PREFIX = "TEST-";

export function testProductId(offset: number): number {
  return TEST_ID_MIN + offset;
}

export function mongoTestClient(): MongoClient {
  const dotenv = loadDotEnv();
  const user = process.env.MONGO_SVC_CATALOG_USER ?? "svc_catalog";
  const password = process.env.MONGO_SVC_CATALOG_PASSWORD ?? dotenv.MONGO_SVC_CATALOG_PASSWORD ?? "";
  const host = process.env.MONGO_HOST ?? "127.0.0.1";
  const port = process.env.MONGO_PORT ?? dotenv.MONGO_PORT ?? "27017";
  const db = process.env.MONGO_DB ?? "catalog";
  return new MongoClient(
    `mongodb://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${db}?authSource=${db}`,
    { serverSelectionTimeoutMS: 5_000 },
  );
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

export async function cleanupTestProducts(client: MongoClient): Promise<void> {
  const db = client.db(process.env.MONGO_DB ?? "catalog");
  await db.collection("products").deleteMany({
    $or: [
      { product_id: { $gte: TEST_ID_MIN, $lte: TEST_ID_MAX } },
      { sku: { $regex: `^${TEST_SKU_PREFIX}` } },
    ],
  });
}

export interface GraphQLResponse<T = Record<string, unknown>> {
  status: number;
  data: T | null;
  errors?: { message: string; extensions?: Record<string, unknown>; path?: string[] }[];
}

// Toutes les requêtes passent par app.inject() : pas de port ouvert, et c'est
// la vraie pile Fastify + Apollo qui répond (contrôle de rôle compris).
export async function gql<T = Record<string, unknown>>(
  app: FastifyInstance,
  query: string,
  options: { variables?: Record<string, unknown>; token?: string; operationName?: string } = {},
): Promise<GraphQLResponse<T>> {
  const res = await app.inject({
    method: "POST",
    url: "/graphql",
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    payload: {
      query,
      ...(options.variables ? { variables: options.variables } : {}),
      ...(options.operationName ? { operationName: options.operationName } : {}),
    },
  });
  const body = res.json() as { data?: T; errors?: GraphQLResponse["errors"] };
  return {
    status: res.statusCode,
    data: body.data ?? null,
    ...(body.errors ? { errors: body.errors } : {}),
  };
}
