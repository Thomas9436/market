import { ApolloServer } from "@apollo/server";
import fastifyApollo, { fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { contract } from "./config/contract.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { httpDuration, initMetrics, registry } from "./config/metrics.js";
import { getHealth, getReady } from "./controllers/ops.controller.js";
import { apolloOpsPlugin, formatGraphQLError, registerErrorHandler } from "./exceptions/handler.js";
import { buildResolvers } from "./resolvers/index.js";
import { createContext, type GraphQLContext } from "./security/requireRoles.js";

export async function buildApp(): Promise<FastifyInstance> {
  const e = env();
  const loaded = contract();
  initMetrics();

  const app = Fastify({
    loggerInstance: logger() as unknown as FastifyBaseLogger,
    requestTimeout: e.REQUEST_TIMEOUT_MS,
    genReqId: () => crypto.randomUUID(),
  });

  registerErrorHandler(app);

  app.addHook("onResponse", async (request, reply) => {
    httpDuration.observe(
      {
        method: request.method,
        route: request.routeOptions?.url ?? "inconnue",
        status: String(reply.statusCode),
      },
      reply.elapsedTime / 1000,
    );
  });

  app.get("/metrics", async (_request, reply) => {
    await reply.type(registry.contentType).send(await registry.metrics());
  });
  app.get("/health", getHealth);
  app.get("/ready", getReady);

  const apollo = new ApolloServer<GraphQLContext>({
    typeDefs: loaded.sdl,
    resolvers: buildResolvers(),
    // L'introspection et Apollo Sandbox sont utiles en local, interdits en
    // production (loadEnv refuse la combinaison).
    introspection: e.EXPOSE_DOCS,
    includeStacktraceInErrorResponses: e.NODE_ENV !== "production",
    formatError: formatGraphQLError,
    plugins: [fastifyApolloDrainPlugin(app), apolloOpsPlugin()],
  });
  await apollo.start();

  await app.register(fastifyApollo(apollo), {
    path: e.GRAPHQL_PATH,
    context: async (request) => createContext(request.headers.authorization, request.id),
  });

  app.log.info(
    {
      protegees: loaded.fields.filter((f) => !f.isPublic).length,
      publiques: loaded.fields.filter((f) => f.isPublic).length,
    },
    "Droits chargés depuis le contrat GraphQL (@requireRoles)",
  );

  return app;
}
