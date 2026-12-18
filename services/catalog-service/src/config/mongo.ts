import { MongoClient, type Collection, type Db } from "mongodb";
import type { ProductDocument } from "../entities/product.entity.js";
import { env, mongoUri } from "./env.js";
import { logger } from "./logger.js";
import { mongoErrors } from "./metrics.js";

let client: MongoClient | undefined;

export function getClient(): MongoClient {
  if (client) return client;
  const e = env();
  client = new MongoClient(mongoUri(e), {
    maxPoolSize: e.MONGO_POOL_MAX,
    // Timeouts = pendant du statement_timeout des rôles PostgreSQL : une base
    // lente ne doit pas faire s'empiler les requêtes du service.
    serverSelectionTimeoutMS: e.MONGO_TIMEOUT_MS,
    connectTimeoutMS: e.MONGO_TIMEOUT_MS,
    socketTimeoutMS: e.MONGO_TIMEOUT_MS * 4,
    waitQueueTimeoutMS: e.MONGO_TIMEOUT_MS,
    appName: e.SERVICE_NAME,
    retryWrites: true,
  });
  client.on("error", (err) => {
    mongoErrors.inc();
    logger().error({ err }, "Erreur du client MongoDB");
  });
  return client;
}

export function getDb(): Db {
  return getClient().db(env().MONGO_DB);
}

export function products(): Collection<ProductDocument> {
  return getDb().collection<ProductDocument>(env().MONGO_COLLECTION);
}

// Compteur d'identifiants produit : `{ _id: "product_id", value: <dernier> }`.
// Nom fixe (non configurable) : il est aussi écrit par l'init et le seed Mongo.
export interface CounterDocument {
  _id: string;
  value: number;
}

export function counters(): Collection<CounterDocument> {
  return getDb().collection<CounterDocument>("counters");
}

export async function pingMongo(): Promise<{ latencyMs: number }> {
  const started = process.hrtime.bigint();
  await getDb().command({ ping: 1 });
  return { latencyMs: Number((process.hrtime.bigint() - started) / 1_000_000n) };
}

export async function closeMongo(): Promise<void> {
  if (!client) return;
  await client.close();
  client = undefined;
}
