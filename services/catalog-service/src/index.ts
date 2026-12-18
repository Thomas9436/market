import { closePool } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { closeMongo, pingMongo } from "./config/mongo.js";
import { startTracing, stopTracing } from "./config/tracing.js";

async function main(): Promise<void> {
  const e = env();
  const log = logger();

  await startTracing();

  const { buildApp } = await import("./app.js");
  const app = await buildApp();

  // Vérification non bloquante : le service démarre même si MongoDB n'est pas
  // encore prêt (Docker le redémarre), mais le message est explicite.
  try {
    const { latencyMs } = await pingMongo();
    log.info({ latencyMs, db: e.MONGO_DB }, "MongoDB joignable");
    // Le seed écrit les produits directement dans MongoDB : sans ce recalage, le
    // compteur repartirait de 0 et chaque création heurterait l'index unique.
    const { syncProductIdCounter } = await import("./repositories/product.repository.js");
    const counter = await syncProductIdCounter();
    log.info({ counter }, "Compteur product_id aligné sur le catalogue");
  } catch (err) {
    log.error({ err: (err as Error).message }, "MongoDB injoignable au démarrage (/ready renverra 503)");
  }

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, "Arrêt demandé : on cesse d'accepter de nouvelles requêtes");
    try {
      await app.close();
      await closeMongo();
      await closePool();
      await stopTracing();
      log.info("Arrêt propre terminé");
      process.exit(0);
    } catch (err) {
      log.error({ err }, "Arrêt propre impossible");
      process.exit(1);
    }
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => {
    log.error({ reason }, "Promesse rejetée non gérée");
  });

  await app.listen({ port: e.PORT, host: e.HOST });
  log.info(
    { port: e.PORT, graphql: e.GRAPHQL_PATH, contrat: e.GRAPHQL_SCHEMA, introspection: e.EXPOSE_DOCS },
    `${e.SERVICE_NAME} ${e.SERVICE_VERSION} démarré`,
  );
}

main().catch((err) => {
  console.error("Démarrage impossible :", err instanceof Error ? err.message : err);
  process.exit(1);
});
