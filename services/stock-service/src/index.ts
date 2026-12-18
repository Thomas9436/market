import { closePool } from "./config/db.js";
import { env } from "./config/env.js";
import { closeProducer } from "./config/kafka.js";
import { logger } from "./config/logger.js";
import { startTracing, stopTracing } from "./config/tracing.js";
import { startOutboxRelay, stopOutboxRelay } from "./services/outboxRelay.service.js";

async function main(): Promise<void> {
  const e = env();
  const log = logger();

  await startTracing();

  const { buildApp } = await import("./app.js");
  const app = await buildApp();

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, "Arrêt demandé : on cesse d'accepter de nouvelles requêtes");
    try {
      // Dans cet ordre : on arrête d'abord le relais, puis on ferme le
      // producteur Kafka, puis la base. Un lot en cours a ainsi le temps de
      // finir sa transaction avant que le pool disparaisse.
      stopOutboxRelay();
      await app.close();
      await closeProducer();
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

  // Après le listen : le service répond aux sondes même si Kafka est absent.
  await app.listen({ port: e.PORT, host: e.HOST });
  startOutboxRelay();
  log.info(
    { port: e.PORT, docs: e.EXPOSE_DOCS ? `/docs` : "désactivé", contrat: e.OPENAPI_CONTRACT },
    `${e.SERVICE_NAME} ${e.SERVICE_VERSION} démarré`,
  );
}

main().catch((err) => {
  console.error("Démarrage impossible :", err instanceof Error ? err.message : err);
  process.exit(1);
});
