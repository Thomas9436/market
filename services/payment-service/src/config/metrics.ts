import { collectDefaultMetrics, Counter, Histogram, Registry } from "@prometheus-io/client";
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

export const paymentOutcomes = new Counter({
  name: "payment_outcomes_total",
  help: "Issues des demandes de paiement",
  labelNames: ["outcome"] as const,
  registers: [registry],
});

export const authDenied = new Counter({
  name: "auth_denied_total",
  help: "Requêtes refusées pour authentification ou autorisation",
  labelNames: ["status", "route"] as const,
  registers: [registry],
});

export const dbQueryErrors = new Counter({
  name: "db_query_errors_total",
  help: "Erreurs SQL remontées par le pool PostgreSQL",
  registers: [registry],
});

export function initMetrics(): void {
  if (started) return;
  registry.setDefaultLabels({ service: env().SERVICE_NAME });
  collectDefaultMetrics({ register: registry });
  started = true;
}
