import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PublishedMessage, Publisher } from "../../src/config/kafka.js";
import { adminPool, buildTestApp } from "./setup.js";

// Relais de l'outbox contre une VRAIE base PostgreSQL, avec un faux producteur
// Kafka : ce qui est vérifié ici, c'est la transaction (verrou, marquage,
// annulation), pas le protocole Kafka.
let app: FastifyInstance;
let admin: Pool;
let relayOnce: (publisher?: Publisher) => Promise<number>;

const AGREGAT = "990001";

/** Producteur en mémoire : retient ce qu'on lui envoie, ou échoue à la demande. */
function fauxProducteur(): Publisher & { envoyes: PublishedMessage[]; topics: string[]; enPanne: boolean } {
  return {
    envoyes: [],
    topics: [],
    enPanne: false,
    async publish(topic, messages) {
      if (this.enPanne) throw new Error("broker injoignable");
      this.topics.push(topic);
      this.envoyes.push(...messages);
    },
  } as Publisher & { envoyes: PublishedMessage[]; topics: string[]; enPanne: boolean };
}

async function insererEvenements(): Promise<string[]> {
  const res = await admin.query<{ event_id: string }>(
    `INSERT INTO orders.outbox (aggregate_type, aggregate_id, event_type, payload)
     VALUES ('order', $1, 'order_created', $2::jsonb),
            ('order', $1, 'order_paid',    $3::jsonb)
     RETURNING event_id`,
    [
      AGREGAT,
      JSON.stringify({
        order_ref: "ORD-99000101",
        total_cents: 1200,
        item_count: 1,
        total_quantity: 1,
        items: [{ product_id: 1, quantity: 1 }],
      }),
      JSON.stringify({ order_ref: "ORD-99000101", payment_id: "PAY-TEST", total_cents: 1200 }),
    ],
  );
  return res.rows.map((r) => r.event_id);
}

const nettoyer = () =>
  admin.query(`DELETE FROM orders.outbox WHERE aggregate_id = $1`, [AGREGAT]);

beforeAll(async () => {
  ({ app } = await buildTestApp());
  admin = adminPool();
  ({ relayOnce } = await import("../../src/services/outboxRelay.service.js"));
  await nettoyer();
});

beforeEach(nettoyer);

afterAll(async () => {
  await nettoyer();
  await admin.end();
  await app.close();
});

describe("relayOnce()", () => {
  it("publie les événements en attente et les marque publiés", async () => {
    const ids = await insererEvenements();
    const producteur = fauxProducteur();

    const publies = await relayOnce(producteur);

    expect(publies).toBeGreaterThanOrEqual(2);
    const miens = producteur.envoyes.filter((m) => m.key === AGREGAT);
    expect(miens).toHaveLength(2);
    expect(miens.map((m) => m.headers.event_type)).toEqual(["order_created", "order_paid"]);
    expect(producteur.topics).toContain("market.orders.events");

    const { rows } = await admin.query<{ manquants: string }>(
      `SELECT count(*)::text AS manquants FROM orders.outbox
        WHERE event_id = ANY($1::uuid[]) AND published_at IS NULL`,
      [ids],
    );
    expect(rows[0].manquants).toBe("0");
  });

  it("ne republie pas un événement déjà publié", async () => {
    await insererEvenements();
    await relayOnce(fauxProducteur());

    const deuxieme = fauxProducteur();
    await relayOnce(deuxieme);

    expect(deuxieme.envoyes.filter((m) => m.key === AGREGAT)).toHaveLength(0);
  });

  it("ne perd aucun événement si Kafka est injoignable", async () => {
    // Le cœur du motif outbox : si la publication échoue, la transaction est
    // annulée, published_at reste NULL et l'événement repart au tour suivant.
    const ids = await insererEvenements();
    const enPanne = fauxProducteur();
    enPanne.enPanne = true;

    await expect(relayOnce(enPanne)).rejects.toThrow(/injoignable/);

    const { rows } = await admin.query<{ attente: string }>(
      `SELECT count(*)::text AS attente FROM orders.outbox
        WHERE event_id = ANY($1::uuid[]) AND published_at IS NULL`,
      [ids],
    );
    expect(rows[0].attente).toBe("2");

    // Kafka revient : le relais rattrape son retard.
    const retabli = fauxProducteur();
    await relayOnce(retabli);
    expect(retabli.envoyes.filter((m) => m.key === AGREGAT)).toHaveLength(2);
  });

  it("publie une enveloppe conforme au contrat", async () => {
    await insererEvenements();
    const producteur = fauxProducteur();
    await relayOnce(producteur);

    const message = producteur.envoyes.find((m) => m.headers.event_type === "order_created")!;
    const enveloppe = JSON.parse(message.value);
    expect(enveloppe).toMatchObject({
      event_type: "order_created",
      event_version: 1,
      producer: "orders-service",
      aggregate_type: "order",
      aggregate_id: AGREGAT,
    });
    // occurred_at vient de created_at : une date ISO avec fuseau.
    expect(enveloppe.occurred_at).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });
});
