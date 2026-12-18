import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { beforeAll, describe, expect, it } from "vitest";
import type { OutboxRow } from "../../src/entities/order.entity.js";
import { toEnvelope } from "../../src/services/outboxRelay.service.js";

// Contract-first : ce test lit les contrats de contracts/events/ et vérifie que
// ce que le relais publie leur est conforme. Si quelqu'un ajoute un
// insertEvent() sans écrire le schéma, ou change une charge utile sans toucher
// au contrat, la CI échoue ici — pas en démonstration devant le jury.
const here = dirname(fileURLToPath(import.meta.url));
const EVENTS_DIR = join(here, "../../../../contracts/events");
const SERVICE_SOURCE = join(here, "../../src/services/order.service.ts");

type Schema = Record<string, unknown> & { $id: string; examples?: unknown[] };

const lire = (fichier: string): Schema =>
  JSON.parse(readFileSync(join(EVENTS_DIR, fichier), "utf8")) as Schema;

const fichiers = readdirSync(EVENTS_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort();
const schemasEvenements = fichiers.filter((f) => f !== "envelope.json");

let ajv: Ajv2020;

beforeAll(() => {
  ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  // L'enveloppe d'abord : les autres schémas la référencent par ./envelope.json.
  ajv.addSchema(lire("envelope.json"), "./envelope.json");
  for (const f of schemasEvenements) ajv.addSchema(lire(f), `./${f}`);
});

describe("contracts/events/", () => {
  it("contient au moins l'enveloppe et les événements de commande", () => {
    expect(fichiers).toContain("envelope.json");
    expect(schemasEvenements).toEqual(
      expect.arrayContaining([
        "click.json",
        "order_cancelled.json",
        "order_created.json",
        "order_paid.json",
        "payment_refused.json",
        "stock_changed.json",
      ]),
    );
  });

  it.each(schemasEvenements)("%s compile et son exemple est valide", (fichier) => {
    const schema = lire(fichier);
    const valider = ajv.getSchema(`./${fichier}`);
    expect(valider, `schéma ${fichier} non compilé`).toBeDefined();
    expect(schema.examples, `${fichier} doit porter au moins un exemple`).toBeTruthy();
    for (const exemple of schema.examples ?? []) {
      const ok = valider!(exemple);
      expect(ok, `${fichier} : ${ajv.errorsText(valider!.errors)}`).toBe(true);
    }
  });

  it.each(schemasEvenements)("%s interdit un champ inconnu dans l'enveloppe", (fichier) => {
    const schema = lire(fichier);
    const valider = ajv.getSchema(`./${fichier}`)!;
    const exemple = structuredClone(schema.examples![0]) as Record<string, unknown>;
    valider({ ...exemple, champ_invente: "x" });
    expect(valider.errors, `${fichier} accepte un champ inconnu`).not.toBeNull();
  });

  it("n'autorise aucun champ qui ressemble à une donnée personnelle", () => {
    // Règle du volet 2 : l'email client est remplacé par un code dès staging ;
    // un événement ne doit donc jamais le transporter en clair.
    const interdits = ["email", "password", "card_number", "iban", "phone", "ip_address"];
    for (const fichier of schemasEvenements) {
      const texte = JSON.stringify(lire(fichier));
      for (const mot of interdits) {
        expect(texte, `${fichier} mentionne « ${mot} » comme champ`).not.toMatch(
          new RegExp(`"${mot}"\\s*:\\s*\\{`),
        );
      }
    }
  });
});

describe("ce que publie le relais", () => {
  const ligneDeBase = {
    event_id: "0f5b7a9e-6c1d-4d4a-9f2e-3b8c5a1d7e40",
    seq: "1",
    aggregate_type: "order",
    aggregate_id: "10001",
    created_at: new Date("2026-12-07T10:14:32.118Z"),
    published_at: null,
  };

  const cas: Array<{ type: string; payload: Record<string, unknown> }> = [
    {
      type: "order_created",
      payload: {
        order_ref: "ORD-00010001",
        customer_ref: "CUS-000142",
        total_cents: 8990,
        item_count: 1,
        total_quantity: 2,
        items: [{ product_id: 12, quantity: 2 }],
      },
    },
    {
      type: "order_paid",
      payload: { order_ref: "ORD-00010001", payment_id: "PAY-7F3A2B", total_cents: 8990 },
    },
    {
      type: "order_cancelled",
      payload: { order_ref: "ORD-00010003", reason: "insufficient_stock" },
    },
    {
      type: "payment_refused",
      payload: {
        order_ref: "ORD-00010002",
        payment_id: "PAY-9C4D1E",
        reason: "amount_above_limit",
        total_cents: 24500,
      },
    },
  ];

  it.each(cas)("l'enveloppe de $type est conforme à son contrat", ({ type, payload }) => {
    const ligne: OutboxRow = { ...ligneDeBase, event_type: type, payload };
    const valider = ajv.getSchema(`./${type}.json`)!;
    const ok = valider(toEnvelope(ligne));
    expect(ok, `${type} : ${ajv.errorsText(valider.errors)}`).toBe(true);
  });

  it("chaque insertEvent() de la saga a un contrat", () => {
    // Garde-fou : on relit le code de la saga et on exige un schéma pour chaque
    // type d'événement qu'elle écrit dans l'outbox.
    const source = readFileSync(SERVICE_SOURCE, "utf8");
    const types = [...source.matchAll(/eventType:\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(types.length).toBeGreaterThan(0);
    for (const type of new Set(types)) {
      expect(schemasEvenements, `aucun contrat pour ${type}`).toContain(`${type}.json`);
    }
  });
});
