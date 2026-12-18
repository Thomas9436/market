import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { kafkaPublisher, type Publisher, type PublishedMessage } from "../config/kafka.js";
import { logger } from "../config/logger.js";
import {
  outboxPending,
  outboxPublishErrors,
  outboxPublished,
  outboxRelayDuration,
} from "../config/metrics.js";
import type { OutboxRow } from "../entities/order.entity.js";
import { countPending, lockUnpublished, markPublished } from "../repositories/outbox.repository.js";

// Version du contrat de chaque type d'événement (contracts/events/*.json,
// champ event_version). À incrémenter ici ET dans le schéma le jour où la forme
// d'une charge utile change de façon incompatible.
const EVENT_VERSIONS: Record<string, number> = {
  order_created: 1,
  order_paid: 1,
  order_cancelled: 1,
  payment_refused: 1,
};

const PRODUCER = "orders-service";

export interface EventEnvelope {
  event_id: string;
  event_type: string;
  event_version: number;
  occurred_at: string;
  producer: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
}

/**
 * Met une ligne d'outbox dans l'enveloppe commune
 * ([`contracts/events/envelope.json`](../../../../contracts/events/envelope.json)).
 *
 * `occurred_at` est la date d'ÉCRITURE en base (`created_at`), pas celle de la
 * publication : c'est le temps de l'événement métier, celui dont Spark a besoin
 * pour ses fenêtres et son watermark. Un relais en retard ne décale donc pas
 * les statistiques du jour.
 */
export function toEnvelope(row: OutboxRow): EventEnvelope {
  const version = EVENT_VERSIONS[row.event_type];
  if (version === undefined) {
    // Un type inconnu signifie qu'un développeur a ajouté un insertEvent() sans
    // écrire le contrat : on refuse de publier un message hors contrat.
    throw new Error(`Type d'événement sans contrat : ${row.event_type}`);
  }
  return {
    event_id: row.event_id,
    event_type: row.event_type,
    event_version: version,
    occurred_at: new Date(row.created_at).toISOString(),
    producer: PRODUCER,
    aggregate_type: row.aggregate_type,
    aggregate_id: String(row.aggregate_id),
    payload: row.payload,
  };
}

/**
 * Message Kafka prêt à partir. La clé de partition est l'identifiant de la
 * commande : tous les événements d'une même commande vont dans la même
 * partition, donc `order_created` arrive toujours avant `order_paid`.
 */
export function toMessage(row: OutboxRow): PublishedMessage {
  const envelope = toEnvelope(row);
  return {
    key: envelope.aggregate_id,
    value: JSON.stringify(envelope),
    headers: { event_id: envelope.event_id, event_type: envelope.event_type },
  };
}

/**
 * Publie un lot d'événements en attente. Renvoie le nombre d'événements publiés.
 *
 * Ordre des opérations, et pourquoi : on verrouille, on publie, PUIS on marque
 * dans la même transaction. Si la publication échoue, la transaction est
 * annulée et les événements repartiront au tour suivant. Si c'est le COMMIT qui
 * échoue après une publication réussie, l'événement sera republié : la livraison
 * est donc « au moins une fois », jamais « au plus une fois ». C'est le bon
 * compromis — perdre une commande serait pire qu'en compter une deux fois — et
 * le consommateur déduplique sur `event_id` (voir ADR-006).
 */
export async function relayOnce(publisher: Publisher = kafkaPublisher): Promise<number> {
  const e = env();
  const fin = outboxRelayDuration.startTimer();
  try {
    const published = await withTransaction(async (client) => {
      const rows = await lockUnpublished(client, e.OUTBOX_RELAY_BATCH_SIZE);
      if (rows.length === 0) return 0;

      const messages = rows.map(toMessage);
      await publisher.publish(e.KAFKA_TOPIC_ORDERS, messages);
      await markPublished(client, rows.map((r) => r.event_id));

      for (const row of rows) outboxPublished.inc({ event_type: row.event_type });
      return rows.length;
    });
    fin({ result: "ok" });
    return published;
  } catch (err) {
    fin({ result: "erreur" });
    outboxPublishErrors.inc();
    throw err;
  }
}

let timer: NodeJS.Timeout | undefined;
let running = false;

/**
 * Démarre la boucle de relais. `unref()` : ce minuteur ne doit pas empêcher le
 * processus de s'arrêter. Le garde `running` évite que deux tours se
 * chevauchent si un lot est plus lent que l'intervalle.
 */
export function startOutboxRelay(publisher: Publisher = kafkaPublisher): void {
  const e = env();
  if (!e.KAFKA_ENABLED) {
    logger().warn("KAFKA_ENABLED=false : le relais de l'outbox ne démarre pas");
    return;
  }
  if (timer) return;

  const tick = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const n = await relayOnce(publisher);
      if (n > 0) logger().info({ publies: n }, "Événements de l'outbox publiés sur Kafka");
      outboxPending.set(await countPending());
    } catch (err) {
      // On journalise et on réessaie au tour suivant : un broker absent ne doit
      // pas faire tomber le service, les commandes continuent d'être acceptées.
      logger().error({ err }, "Relais de l'outbox en échec, nouvel essai au prochain tour");
    } finally {
      running = false;
    }
  };

  timer = setInterval(() => void tick(), e.OUTBOX_RELAY_INTERVAL_MS);
  timer.unref();
  logger().info(
    { intervalle_ms: e.OUTBOX_RELAY_INTERVAL_MS, lot: e.OUTBOX_RELAY_BATCH_SIZE, topic: e.KAFKA_TOPIC_ORDERS },
    "Relais de l'outbox démarré",
  );
  void tick();
}

export function stopOutboxRelay(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = undefined;
}
