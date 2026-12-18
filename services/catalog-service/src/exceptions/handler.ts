import { unwrapResolverError } from "@apollo/server/errors";
import type { ApolloServerPlugin, GraphQLRequestContext } from "@apollo/server";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  GraphQLError,
  Kind,
  type DocumentNode,
  type GraphQLFormattedError,
  type SelectionSetNode,
} from "graphql";
import { env } from "../config/env.js";
import { authDenied, graphqlDuration } from "../config/metrics.js";
import { currentTraceId } from "../config/tracing.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import type { GraphQLContext } from "../security/requireRoles.js";
import { AppError, BadRequestError } from "./errors.js";

const BASE = "https://market.local/problems";

const MONGO_CODES = {
  DUPLICATE_KEY: 11000,
  VALIDATION_FAILED: 121,
} as const;

function isMongoError(err: unknown): err is { code?: number; codeName?: string; message: string } {
  return typeof err === "object" && err !== null && "message" in err;
}

// Une violation de la validation JSON Schema de MongoDB est une erreur de
// requête (400), pas une panne du service (500).
export function toAppError(err: unknown): AppError | undefined {
  if (err instanceof AppError) return err;
  if (isMongoError(err)) {
    if (err.code === MONGO_CODES.DUPLICATE_KEY) {
      return new BadRequestError("Un produit avec cette valeur unique existe déjà (SKU, slug ou product_id).");
    }
    if (err.code === MONGO_CODES.VALIDATION_FAILED || err.codeName === "DocumentValidationFailure") {
      return new BadRequestError(
        "Document refusé par la validation du catalogue (champs obligatoires, prix en centimes, status).",
      );
    }
  }
  return undefined;
}

/**
 * GraphQL renvoie habituellement 200 avec un tableau `errors`. Le projet exige
 * de VRAIS 401 et 403 (la gateway et le dashboard s'appuient dessus) : ce
 * plugin aligne le code HTTP sur l'erreur la plus grave rencontrée, journalise
 * les refus dans ops.app_logs et alimente les métriques.
 */
export function apolloOpsPlugin(): ApolloServerPlugin<GraphQLContext> {
  return {
    async requestDidStart(requestContext: GraphQLRequestContext<GraphQLContext>) {
      const started = process.hrtime.bigint();
      const operationName = requestContext.request.operationName ?? "anonyme";
      let operationType = "query";
      let worstStatus = 200;

      return {
        async didResolveOperation(ctx) {
          operationType = ctx.operation?.operation ?? "query";
          const max = env().GRAPHQL_MAX_DEPTH;
          const depth = documentDepth(ctx.document);
          // Sans limite, une requête imbriquée peut faire tomber le service.
          if (depth > max) {
            throw new GraphQLError(
              `Requête trop imbriquée (profondeur ${depth}, maximum ${max}).`,
              { extensions: { code: "QUERY_TOO_DEEP", http: { status: 400 } } },
            );
          }
        },

        async didEncounterErrors(ctx) {
          const traceId = (await currentTraceId()) ?? ctx.contextValue.traceId;
          for (const error of ctx.errors) {
            const appError = toAppError(unwrapResolverError(error));
            const status = appError?.status ?? statusFromFormatted(error);
            worstStatus = Math.max(worstStatus, status);

            const isAuthProblem = status === 401 || status === 403;
            if (isAuthProblem) {
              authDenied.inc({ status: String(status), route: `${operationType}.${operationName}` });
            }
            await writeAppLog({
              level: status >= 500 ? "ERROR" : "WARN",
              event: isAuthProblem
                ? status === 401
                  ? "auth.unauthorized"
                  : "auth.forbidden"
                : `graphql.${status}`,
              message: (appError?.message ?? error.message).slice(0, 500),
              traceId,
              ...(ctx.contextValue.auth
                ? { userSub: ctx.contextValue.auth.sub, userRoles: ctx.contextValue.auth.roles }
                : {}),
              httpMethod: "POST",
              httpPath: env().GRAPHQL_PATH,
              statusCode: status,
              attributes: {
                operation: operationName,
                field: ctx.contextValue.denied?.field ?? error.path?.join(".") ?? null,
                requiredRoles: ctx.contextValue.denied?.requiredRoles ?? null,
              },
            });
          }
        },

        async willSendResponse(ctx) {
          const result = ctx.errors && ctx.errors.length > 0 ? "error" : "ok";
          graphqlDuration.observe(
            { operation: operationName, type: operationType, result },
            Number(process.hrtime.bigint() - started) / 1e9,
          );
          // Seuls les cas où le code HTTP porte une information utile sont
          // remontés : l'authentification, l'autorisation et l'indisponibilité.
          if (ctx.response.http && [401, 403, 503].includes(worstStatus)) {
            ctx.response.http.status = worstStatus;
          }
        },
      };
    },
  };
}

// Même lecture pour une GraphQLError (plugin) et pour sa forme sérialisée
// (formatError) : seules les extensions sont nécessaires.
function statusFromFormatted(error: {
  extensions?: Readonly<Record<string, unknown>> | undefined;
}): number {
  const http = error.extensions?.http as { status?: number } | undefined;
  if (typeof http?.status === "number") return http.status;
  const code = error.extensions?.code;
  if (code === "UNAUTHENTICATED") return 401;
  if (code === "FORBIDDEN") return 403;
  if (code === "GRAPHQL_VALIDATION_FAILED" || code === "BAD_USER_INPUT") return 400;
  return 500;
}

export function documentDepth(document: DocumentNode): number {
  const depthOf = (selectionSet: SelectionSetNode | undefined): number => {
    if (!selectionSet) return 0;
    let max = 0;
    for (const selection of selectionSet.selections) {
      const child =
        selection.kind === Kind.FIELD || selection.kind === Kind.INLINE_FRAGMENT
          ? depthOf(selection.selectionSet)
          : 0;
      max = Math.max(max, 1 + child);
    }
    return max;
  };
  let depth = 0;
  for (const definition of document.definitions) {
    if (definition.kind === Kind.OPERATION_DEFINITION) {
      depth = Math.max(depth, depthOf(definition.selectionSet));
    }
  }
  return depth;
}

// Message d'erreur des résolveurs : le code métier est dans extensions.code,
// et le détail technique est masqué en production.
export function formatGraphQLError(
  formatted: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  const appError = toAppError(unwrapResolverError(error));
  if (appError) {
    return {
      ...formatted,
      message: appError.message,
      extensions: {
        ...formatted.extensions,
        ...appError.extensions,
        code: appError.code,
        http: { status: appError.status },
      },
    };
  }
  if (env().NODE_ENV === "production" && statusFromFormatted(formatted) >= 500) {
    return {
      ...formatted,
      message: "Erreur interne. Communiquez le traceId au support.",
      extensions: { ...formatted.extensions, code: "INTERNAL_SERVER_ERROR" },
    };
  }
  return formatted;
}

// Erreurs des routes REST du service (sondes, /metrics) : même format
// application/problem+json (RFC 9457) que les services REST du projet.
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(async (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    const traceId = (await currentTraceId()) ?? request.id;
    const appError = toAppError(error);
    const status = appError?.status ?? error.statusCode ?? 500;

    if (!appError) request.log.error({ err: error }, "Erreur non gérée");

    const problem: Record<string, unknown> = {
      ...(appError?.extensions ?? {}),
      type: `${BASE}/${appError?.code.toLowerCase() ?? "internal-error"}`,
      title: appError ? appError.code : "Erreur interne",
      status,
      detail:
        appError?.message ??
        (env().NODE_ENV === "production" ? "Une erreur interne est survenue." : error.message),
      instance: request.url,
      traceId,
    };
    return reply.code(status).type("application/problem+json").send(problem);
  });

  app.setNotFoundHandler(async (request, reply) => {
    const traceId = (await currentTraceId()) ?? request.id;
    return reply
      .code(404)
      .type("application/problem+json")
      .send({
        type: `${BASE}/not-found`,
        title: "Ressource inconnue",
        status: 404,
        detail: `Aucune route ${request.method} ${request.url}. L'API du catalogue est en GraphQL sur ${env().GRAPHQL_PATH}.`,
        instance: request.url,
        traceId,
      });
  });
}
