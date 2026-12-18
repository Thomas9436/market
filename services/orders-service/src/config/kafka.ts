import { Kafka, type Producer } from "kafkajs";
import { env } from "./env.js";
import { logger } from "./logger.js";

// Producteur Kafka du service Commandes. Un seul producteur pour tout le
// processus : kafkajs gère lui-même le pool de connexions aux brokers.
//
// `idempotent: true` est le réglage qui compte ici : en cas de nouvel essai
// après une coupure réseau, le broker reconnaît le message déjà écrit et ne le
// duplique pas (il numérote les envois par producteur et par partition). Avec
// `acks: -1` (toutes les répliques), un message accepté est un message durable.
let kafka: Kafka | undefined;
let producer: Producer | undefined;
let connecting: Promise<Producer> | undefined;

export interface PublishedMessage {
  /** Clé de partition : tout ce qui partage une clé reste ordonné. */
  key: string;
  /** Enveloppe complète, déjà sérialisée par l'appelant. */
  value: string;
  /** Repris dans les en-têtes Kafka pour qu'un consommateur déduplique sans lire la charge utile. */
  headers: Record<string, string>;
}

export interface Publisher {
  publish(topic: string, messages: readonly PublishedMessage[]): Promise<void>;
}

function build(): Kafka {
  const e = env();
  return new Kafka({
    clientId: e.KAFKA_CLIENT_ID,
    brokers: e.KAFKA_BROKERS.split(",").map((b) => b.trim()).filter(Boolean),
    // Le relais réessaie de lui-même au tour suivant : inutile que kafkajs
    // bloque longtemps sur un broker absent, cela retarderait l'arrêt du service.
    connectionTimeout: e.KAFKA_CONNECTION_TIMEOUT_MS,
    requestTimeout: e.KAFKA_REQUEST_TIMEOUT_MS,
    retry: { retries: 3, initialRetryTime: 200 },
    logLevel: 1, // ERROR : les journaux de kafkajs sont très verbeux en INFO.
  });
}

export async function getProducer(): Promise<Producer> {
  if (producer) return producer;
  if (connecting) return connecting;
  connecting = (async () => {
    kafka ??= build();
    const p = kafka.producer({ idempotent: true, maxInFlightRequests: 1 });
    await p.connect();
    producer = p;
    logger().info({ brokers: env().KAFKA_BROKERS }, "Producteur Kafka connecté");
    return p;
  })();
  try {
    return await connecting;
  } catch (err) {
    connecting = undefined;
    throw err;
  } finally {
    if (producer) connecting = undefined;
  }
}

/** Publisher réel, utilisé en production. Les tests en injectent un faux. */
export const kafkaPublisher: Publisher = {
  async publish(topic, messages) {
    const p = await getProducer();
    await p.send({
      topic,
      acks: -1,
      messages: messages.map((m) => ({ key: m.key, value: m.value, headers: m.headers })),
    });
  },
};

export async function closeProducer(): Promise<void> {
  if (!producer) return;
  await producer.disconnect();
  producer = undefined;
  kafka = undefined;
}
