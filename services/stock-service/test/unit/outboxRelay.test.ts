import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedMessage, Publisher } from "../../src/config/kafka.js";
import type { OutboxRow } from "../../src/entities/inventory.entity.js";

// Ce test porte sur la MÉCANIQUE du relais (ordre des opérations, comportement
// en panne de Kafka), pas sur la forme des messages : la conformité au contrat
// est vérifiée par eventsContract.test.ts. On remplace donc la base et l'env par
// des doubles, sans conteneur.

const appels: string[] = [];

const ligne = (over: Partial<OutboxRow> = {}): OutboxRow => ({
  event_id: "d9e3f4a5-6b78-4c90-9d1e-3f4a5b6c7d8e",
  seq: "1",
  aggregate_type: "stock",
  aggregate_id: "3",
  event_type: "stock_changed",
  payload: { warehouse_id: 3, product_id: 12, movement_type: "RESERVE" },
  created_at: new Date("2026-12-07T10:14:32.602Z"),
  published_at: null,
  ...over,
});

let aVerrouiller: OutboxRow[] = [];

vi.mock("../../src/config/env.js", () => ({
  env: () => ({
    KAFKA_ENABLED: true,
    KAFKA_TOPIC_STOCK: "market.stock.events",
    OUTBOX_RELAY_BATCH_SIZE: 100,
    OUTBOX_RELAY_INTERVAL_MS: 1000,
  }),
}));

vi.mock("../../src/config/db.js", () => ({
  // Une « transaction » qui note si elle a été ouverte : le relais doit tout
  // faire dedans (verrou, publication, marquage).
  withTransaction: async (fn: (client: unknown) => Promise<unknown>) => {
    appels.push("begin");
    const resultat = await fn({});
    appels.push("commit");
    return resultat;
  },
}));

vi.mock("../../src/repositories/outbox.repository.js", () => ({
  lockUnpublished: async () => {
    appels.push("lock");
    return aVerrouiller;
  },
  markPublished: async (_client: unknown, ids: readonly string[]) => {
    appels.push(`mark:${ids.join(",")}`);
  },
  countPending: async () => 0,
}));

const { relayOnce } = await import("../../src/services/outboxRelay.service.js");

const publieur = (
  surPublication: (topic: string, messages: PublishedMessage[]) => void = () => {},
): Publisher => ({
  publish: async (topic: string, messages: PublishedMessage[]) => {
    appels.push(`publish:${topic}:${messages.length}`);
    surPublication(topic, messages);
  },
});

beforeEach(() => {
  appels.length = 0;
  aVerrouiller = [];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("relayOnce()", () => {
  it("ne publie rien et n'écrit rien quand l'outbox est vide", async () => {
    expect(await relayOnce(publieur())).toBe(0);
    expect(appels).toEqual(["begin", "lock", "commit"]);
  });

  it("publie AVANT de marquer, dans la même transaction", async () => {
    // L'ordre est ce qui rend la livraison « au moins une fois » : on ne marque
    // jamais un événement qui n'est pas parti sur Kafka.
    aVerrouiller = [ligne(), ligne({ event_id: "11111111-2222-4333-8444-555555555555", seq: "2" })];
    expect(await relayOnce(publieur())).toBe(2);
    expect(appels).toEqual([
      "begin",
      "lock",
      "publish:market.stock.events:2",
      "mark:d9e3f4a5-6b78-4c90-9d1e-3f4a5b6c7d8e,11111111-2222-4333-8444-555555555555",
      "commit",
    ]);
  });

  it("publie sur le topic de stock, avec l'entrepôt en clé", async () => {
    aVerrouiller = [ligne({ aggregate_id: "5" })];
    let vus: PublishedMessage[] = [];
    await relayOnce(publieur((_topic, messages) => (vus = messages)));
    expect(vus).toHaveLength(1);
    expect(vus[0]?.key).toBe("5");
  });

  it("n'annule pas le marquage : Kafka en panne, rien n'est marqué", async () => {
    aVerrouiller = [ligne()];
    const casse: Publisher = {
      publish: async () => {
        appels.push("publish:erreur");
        throw new Error("broker injoignable");
      },
    };
    await expect(relayOnce(casse)).rejects.toThrow(/broker/);
    // Pas de "mark:", pas de "commit" : les événements repartiront au tour suivant.
    expect(appels).toEqual(["begin", "lock", "publish:erreur"]);
  });

  it("refuse le lot entier si un type d'événement n'a pas de contrat", async () => {
    // Mieux vaut bloquer le relais (visible en métrique) que publier un message
    // hors contrat que Spark ne saura pas lire.
    aVerrouiller = [ligne(), ligne({ event_id: "99999999-2222-4333-8444-555555555555", event_type: "stock_evaporated" })];
    await expect(relayOnce(publieur())).rejects.toThrow(/sans contrat/);
    expect(appels).toEqual(["begin", "lock"]);
  });
});
