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

export const sagaOutcomes = new Counter({
  name: "order_saga_outcomes_total",
  help: "Issues de la saga de commande",
  labelNames: ["outcome"] as const,
  registers: [registry],
});

export const sagaStepDuration = new Histogram({
  name: "order_saga_step_duration_seconds",
  help: "Durée des étapes de la saga",
  labelNames: ["step", "result"] as const,
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

export const dependencyCalls = new Counter({
  name: "dependency_calls_total",
  help: "Appels sortants vers les autres services",
  labelNames: ["dependency", "result"] as const,
  registers: [registry],
});

// 0 = fermé, 1 = ouvert, 2 = semi-ouvert. Permet de montrer l'ouverture du
// circuit dans Grafana au moment où un service tombe.
export const circuitState = new Gauge({
  name: "circuit_breaker_state",
  help: "État des circuits breakers (0 fermé, 1 ouvert, 2 semi-ouvert)",
  labelNames: ["dependency"] as const,
  registers: [registry],
});

export const authDenied = new Counter({
  name: "auth_denied_total",
  help: "Requêtes refusées pour authentification ou autorisation",
  labelNames: ["status", "route"] as const,
  registers: [registry],
});

// --- relais de l'outbox vers Kafka (volet 4) ---
export const outboxPublished = new Counter({
  name: "outbox_events_published_total",
  help: "Événements de l'outbox publiés sur Kafka",
  labelNames: ["event_type"] as const,
  registers: [registry],
});

export const outboxPublishErrors = new Counter({
  name: "outbox_publish_errors_total",
  help: "Échecs de publication d'un lot de l'outbox",
  registers: [registry],
});

// Sert d'alerte : si cette valeur monte sans redescendre, Kafka est injoignable
// ou le relais est arrêté, et le dashboard affiche des chiffres en retard.
export const outboxPending = new Gauge({
  name: "outbox_pending_events",
  help: "Événements écrits en base et pas encore publiés",
  registers: [registry],
});

export const outboxRelayDuration = new Histogram({
  name: "outbox_relay_duration_seconds",
  help: "Durée d'un tour de relais de l'outbox",
  labelNames: ["result"] as const,
  buckets: [0.005, 0.01, 0.05, 0.1, 0.5, 1, 5],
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
