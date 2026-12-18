import { describe, expect, it } from "vitest";
import type { OutboxRow } from "../../src/entities/order.entity.js";
import { toEnvelope, toMessage } from "../../src/services/outboxRelay.service.js";

const ligne: OutboxRow = {
  event_id: "0f5b7a9e-6c1d-4d4a-9f2e-3b8c5a1d7e40",
  seq: "1",
  aggregate_type: "order",
  aggregate_id: "10001",
  event_type: "order_created",
  payload: { order_ref: "ORD-00010001", total_cents: 8990 },
  created_at: new Date("2026-12-07T10:14:32.118Z"),
  published_at: null,
};

describe("toEnvelope()", () => {
  it("prend created_at comme date de l'événement, pas la date de publication", () => {
    // Le relais peut publier avec plusieurs secondes de retard : les fenêtres
    // Spark doivent quand même ranger l'événement à sa vraie heure.
    expect(toEnvelope(ligne).occurred_at).toBe("2026-12-07T10:14:32.118Z");
  });

  it("renseigne le producteur et la version du contrat", () => {
    const enveloppe = toEnvelope(ligne);
    expect(enveloppe.producer).toBe("orders-service");
    expect(enveloppe.event_version).toBe(1);
  });

  it("refuse de publier un type d'événement sans contrat", () => {
    expect(() => toEnvelope({ ...ligne, event_type: "order_teleported" })).toThrow(
      /sans contrat/,
    );
  });
});

describe("toMessage()", () => {
  it("partitionne sur l'identifiant de commande", () => {
    // C'est ce qui garantit que order_created arrive avant order_paid.
    expect(toMessage(ligne).key).toBe("10001");
  });

  it("répète event_id et event_type dans les en-têtes Kafka", () => {
    // Un consommateur peut ainsi dédupliquer sans désérialiser la charge utile.
    expect(toMessage(ligne).headers).toEqual({
      event_id: ligne.event_id,
      event_type: "order_created",
    });
  });

  it("sérialise une enveloppe relisible", () => {
    expect(JSON.parse(toMessage(ligne).value)).toMatchObject({
      event_type: "order_created",
      aggregate_id: "10001",
      payload: { order_ref: "ORD-00010001" },
    });
  });
});
