import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "@prometheus-io/client";
import { env } from "./env.js";

export const registry = new Registry();

let started = false;

export const httpDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "Durée des requêtes HTTP",
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

// Une seule route HTTP (/graphql) : sans ce découpage par opération, toutes les
// requêtes du catalogue seraient confondues dans la même métrique.
export const graphqlDuration = new Histogram({
  name: "graphql_operation_duration_seconds",
  help: "Durée des opérations GraphQL",
  labelNames: ["operation", "type", "result"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

export const authDenied = new Counter({
  name: "auth_denied_total",
  help: "Opérations refusées pour authentification ou autorisation",
  labelNames: ["status", "route"] as const,
  registers: [registry],
});

export const dependencyCalls = new Counter({
  name: "dependency_calls_total",
  help: "Appels sortants vers les autres services",
  labelNames: ["dependency", "result"] as const,
  registers: [registry],
});

export const circuitState = new Gauge({
  name: "circuit_breaker_state",
  help: "État du circuit breaker (0 fermé, 1 ouvert, 2 semi-ouvert)",
  labelNames: ["dependency"] as const,
  registers: [registry],
});

export const mongoErrors = new Counter({
  name: "mongo_query_errors_total",
  help: "Erreurs remontées par le driver MongoDB",
  registers: [registry],
});

export const dbQueryErrors = new Counter({
  name: "db_query_errors_total",
  help: "Erreurs SQL remontées par le pool PostgreSQL (ops.app_logs)",
  registers: [registry],
});

export function initMetrics(): void {
  if (started) return;
  registry.setDefaultLabels({ service: env().SERVICE_NAME });
  collectDefaultMetrics({ register: registry });
  started = true;
}
