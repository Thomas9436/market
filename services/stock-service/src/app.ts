import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import openapiGlue from "fastify-openapi-glue";
import { contract } from "./config/contract.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { httpDuration, initMetrics, registry } from "./config/metrics.js";
import { serviceHandlers } from "./controllers/index.js";
import { registerErrorHandler } from "./exceptions/handler.js";
import { registerAuthorization } from "./security/requireRole.js";

export async function buildApp(): Promise<FastifyInstance> {
  const e = env();
  const loaded = contract();
  initMetrics();

  const app = Fastify({
    // sans ce cast, l'instance est typée avec le logger concret de pino 10 et
    // plus rien n'est assignable à FastifyInstance
    loggerInstance: logger() as unknown as FastifyBaseLogger,
    requestTimeout: e.REQUEST_TIMEOUT_MS,
    genReqId: () => crypto.randomUUID(),
    ajv: { customOptions: { strict: false } },
  });

  // OpenAPI 3.1 utilise le dialecte JSON Schema 2020-12 : le validateur par
  // défaut de Fastify (draft-07) ne comprend pas type: [string, "null"].
  const ajv = new Ajv2020({
    strict: false,
    allErrors: true,
    coerceTypes: "array",
    useDefaults: true,
    removeAdditional: false,
  });
  // ajv-formats est publié en CommonJS : selon l'interop, l'export est direct
  // ou sous .default.
  type AddFormats = (instance: Ajv2020) => void;
  const addFormats =
    (addFormatsModule as unknown as { default?: AddFormats }).default ??
    (addFormatsModule as unknown as AddFormats);
  addFormats(ajv);
  app.setValidatorCompiler(({ schema }) => ajv.compile(schema));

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
  app.get("/metrics", { schema: { hide: true } }, async (_request, reply) => {
    await reply.type(registry.contentType).send(await registry.metrics());
  });

  registerAuthorization(app);

  assertHandlersMatchContract(loaded.operations.map((o) => o.operationId));

  await app.register(openapiGlue, {
    specification: loaded.spec as never,
    serviceHandlers,
  });

  if (e.EXPOSE_DOCS) {
    const [{ default: swagger }, { default: swaggerUi }] = await Promise.all([
      import("@fastify/swagger"),
      import("@fastify/swagger-ui"),
    ]);
    await app.register(swagger, { mode: "static", specification: { document: loaded.spec as never } });
    await app.register(swaggerUi, { routePrefix: "/docs" });
  }

  return app;
}

export function assertHandlersMatchContract(operationIds: readonly string[]): void {
  const implemented = new Set(Object.keys(serviceHandlers));
  const declared = new Set(operationIds);

  const missing = [...declared].filter((id) => !implemented.has(id));
  const extra = [...implemented].filter((id) => !declared.has(id));

  const problems: string[] = [];
  if (missing.length > 0) {
    problems.push(`opération(s) du contrat sans implémentation : ${missing.join(", ")}`);
  }
  if (extra.length > 0) {
    problems.push(`contrôleur(s) sans opération dans le contrat : ${extra.join(", ")}`);
  }
  if (problems.length > 0) {
    throw new Error(`Contrat et contrôleurs désynchronisés — ${problems.join(" ; ")}`);
  }
}
