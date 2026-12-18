import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { env } from "../config/env.js";
import { currentTraceId } from "../config/tracing.js";
import { authDenied } from "../config/metrics.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import {
  AppError,
  BadRequestError,
  ConstraintViolationError,
  DependencyUnavailableError,
  RequestInProgressError,
  ServiceUnavailableError,
} from "./errors.js";

const BASE = "https://market.local/problems";

const PG_CODES = {
  UNIQUE_VIOLATION: "23505",
  CHECK_VIOLATION: "23514",
  FOREIGN_KEY_VIOLATION: "23503",
  INSUFFICIENT_PRIVILEGE: "42501",
  QUERY_CANCELED: "57014",
  INVALID_TEXT_REPRESENTATION: "22P02",
  CONNECTION_FAILURE: "08006",
} as const;

interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  traceId?: string;
  [key: string]: unknown;
}

function isPgError(err: unknown): err is { code: string; constraint?: string; message: string } {
  return typeof err === "object" && err !== null && typeof (err as { code?: unknown }).code === "string";
}

// Traduit les erreurs PostgreSQL connues en erreurs métier : une violation de
// CHECK est un 409, pas un 500.
export function toAppError(err: unknown): AppError | undefined {
  if (err instanceof AppError) return err;

  if (isPgError(err)) {
    switch (err.code) {
      case PG_CODES.CHECK_VIOLATION:
        return new ConstraintViolationError(err.constraint);
      case PG_CODES.FOREIGN_KEY_VIOLATION:
        return new BadRequestError(
          `Référence inconnue (${err.constraint ?? "clé étrangère"}) : vérifiez l'entrepôt ou le produit.`,
        );
      case PG_CODES.INVALID_TEXT_REPRESENTATION:
        return new BadRequestError("Valeur mal formée pour le type attendu (identifiant, énumération).");
      case PG_CODES.QUERY_CANCELED:
        return new ServiceUnavailableError("La requête a dépassé le délai autorisé.", 2);
      case PG_CODES.CONNECTION_FAILURE:
        return new ServiceUnavailableError("Base de données injoignable.", 5);
      case PG_CODES.INSUFFICIENT_PRIVILEGE:
        return new ServiceUnavailableError("Droits insuffisants côté base de données.", 30);
      default:
        return undefined;
    }
  }
  return undefined;
}

// Les champs RFC 9457 ne doivent jamais être écrasés par une extension métier :
// une extension nommée `status` remplacerait le code HTTP par une chaîne, et la
// réponse ne serait plus conforme au contrat.
const RFC9457_FIELDS = new Set(["type", "title", "status", "detail", "instance"]);

function safeExtensions(extensions: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(extensions).filter(([key]) => !RFC9457_FIELDS.has(key)));
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(async (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    const traceId = (await currentTraceId()) ?? request.id;
    const route = request.routeOptions?.url ?? request.url;

    if (error.validation) {
      const problem: Problem = {
        type: `${BASE}/validation-error`,
        title: "Requête invalide",
        status: 400,
        detail: "Le corps de la requête ne respecte pas le contrat.",
        instance: request.url,
        traceId,
        errors: error.validation.map((v) => ({
          field: (v.instancePath || v.schemaPath).replace(/^\//, "").replace(/\//g, "."),
          message: v.message ?? "valeur invalide",
        })),
      };
      request.log.warn({ route, errors: problem.errors }, "Requête rejetée par le contrat");
      await writeAppLog({
        level: "WARN",
        event: "http.validation_error",
        message: "Requête rejetée par le contrat",
        traceId,
        userSub: request.auth?.sub,
        userRoles: request.auth?.roles,
        httpMethod: request.method,
        httpPath: request.url,
        statusCode: 400,
      });
      return reply.code(400).type("application/problem+json").send(problem);
    }

    const appError = toAppError(error);
    if (appError) {
      const problem: Problem = {
        ...safeExtensions(appError.extensions),
        type: appError.type,
        title: appError.title,
        status: appError.status,
        detail: appError.message,
        instance: request.url,
        traceId,
      };
      if (
        appError instanceof ServiceUnavailableError ||
        appError instanceof DependencyUnavailableError ||
        appError instanceof RequestInProgressError
      ) {
        reply.header("Retry-After", String(appError.retryAfterSeconds));
      }

      // Un 401 doit dire COMMENT s'authentifier (RFC 9110 §11.6.1) : sans cet
      // en-tête, un client ne peut pas distinguer « jeton absent » de « route
      // inconnue ». Traefik recopie la réponse du ForwardAuth, donc l'en-tête
      // posé ici arrive bien au navigateur.
      if (appError.status === 401) {
        reply.header("WWW-Authenticate", 'Bearer realm="market"');
      }

      const isAuthProblem = appError.status === 401 || appError.status === 403;
      if (isAuthProblem) {
        authDenied.inc({ status: String(appError.status), route });
      }
      const level = appError.status >= 500 ? "error" : "warn";
      request.log[level]({ route, status: appError.status, err: appError.name }, appError.message);

      await writeAppLog({
        level: appError.status >= 500 ? "ERROR" : "WARN",
        event: isAuthProblem
          ? appError.status === 401
            ? "auth.unauthorized"
            : "auth.forbidden"
          : `http.${appError.status}`,
        message: appError.message,
        traceId,
        userSub: request.auth?.sub,
        userRoles: request.auth?.roles,
        httpMethod: request.method,
        httpPath: request.url,
        statusCode: appError.status,
        attributes: isAuthProblem ? { requiredRoles: appError.extensions.requiredRoles ?? null } : undefined,
      });

      return reply.code(appError.status).type("application/problem+json").send(problem);
    }

    request.log.error({ err: error, route }, "Erreur non gérée");
    await writeAppLog({
      level: "ERROR",
      event: "http.unhandled_error",
      message: error.message.slice(0, 500),
      traceId,
      userSub: request.auth?.sub,
      userRoles: request.auth?.roles,
      httpMethod: request.method,
      httpPath: request.url,
      statusCode: 500,
    });
    const problem: Problem = {
      type: `${BASE}/internal-error`,
      title: "Erreur interne",
      status: 500,
      detail:
        env().NODE_ENV === "production"
          ? "Une erreur interne est survenue. Communiquez le traceId au support."
          : error.message,
      instance: request.url,
      traceId,
    };
    return reply.code(500).type("application/problem+json").send(problem);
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
        detail: `Aucune route ${request.method} ${request.url}.`,
        instance: request.url,
        traceId,
      });
  });
}
