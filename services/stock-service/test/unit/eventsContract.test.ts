import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { beforeAll, describe, expect, it } from "vitest";
import type { OutboxRow, StockRow } from "../../src/entities/inventory.entity.js";
import { toEnvelope, toMessage } from "../../src/services/outboxRelay.service.js";
import { toMovementType } from "../../src/services/stockEvents.js";

// Contract-first : ce test lit contracts/events/stock_changed.json et vérifie
// que ce que le relais publie lui est conforme. Si quelqu'un change la charge
// utile sans toucher au contrat, la CI échoue ici — pas en démonstration devant
// le jury.
const here = dirname(fileURLToPath(import.meta.url));
const EVENTS_DIR = join(here, "../../../../contracts/events");
const EVENTS_SOURCE = join(here, "../../src/services/stockEvents.ts");

type Schema = Record<string, unknown> & { $id: string; examples?: unknown[] };

const lire = (fichier: string): Schema =>
  JSON.parse(readFileSync(join(EVENTS_DIR, fichier), "utf8")) as Schema;

let ajv: Ajv2020;

beforeAll(() => {
  ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  // L'enveloppe d'abord : stock_changed.json la référence par ./envelope.json.
  ajv.addSchema(lire("envelope.json"), "./envelope.json");
  for (const f of readdirSync(EVENTS_DIR).filter((f) => f.endsWith(".json") && f !== "envelope.json")) {
    ajv.addSchema(lire(f), `./${f}`);
  }
});

const ligneStock = (over: Partial<StockRow> = {}): StockRow =>
  ({
    product_id: 12,
    warehouse_id: 3,
    quantity: 140,
    reserved: 12,
    available: 128,
    safety_stock: 10,
    version: 7,
    updated_at: new Date("2026-12-07T10:14:32.602Z"),
    ...over,
  }) as StockRow;

const ligneOutbox = (payload: Record<string, unknown>): OutboxRow => ({
  event_id: "d9e3f4a5-6b78-4c90-9d1e-3f4a5b6c7d8e",
  seq: "1",
  aggregate_type: "stock",
  aggregate_id: "3",
  event_type: "stock_changed",
  payload,
  created_at: new Date("2026-12-07T10:14:32.602Z"),
  published_at: null,
});

/** Reconstitue la charge utile comme le fait recordStockChanged(). */
const charge = (
  row: StockRow,
  movementType: string,
  quantityDelta: number,
  orderId: number | null = null,
): Record<string, unknown> => ({
  warehouse_id: row.warehouse_id,
  product_id: row.product_id,
  movement_type: movementType,
  quantity_delta: quantityDelta,
  quantity: row.quantity,
  reserved: row.reserved,
  available: row.available,
  order_id: orderId,
});

describe("stock_changed", () => {
  it("son contrat existe et son exemple est valide", () => {
    const valider = ajv.getSchema("./stock_changed.json");
    expect(valider, "schéma stock_changed.json non compilé").toBeDefined();
    const schema = lire("stock_changed.json");
    expect(schema.examples?.length, "le contrat doit porter un exemple").toBeGreaterThan(0);
    for (const exemple of schema.examples ?? []) {
      expect(valider!(exemple), ajv.errorsText(valider!.errors)).toBe(true);
    }
  });

  const cas: Array<{ type: string; delta: number; orderId: number | null }> = [
    { type: "RESERVE", delta: 0, orderId: 10042 },
    { type: "RELEASE", delta: 0, orderId: 10042 },
    { type: "CONSUME", delta: -2, orderId: 10042 },
    { type: "RESTOCK", delta: 50, orderId: null },
    { type: "ADJUST", delta: -3, orderId: null },
  ];

  it.each(cas)("l'enveloppe d'un mouvement $type est conforme au contrat", ({ type, delta, orderId }) => {
    const valider = ajv.getSchema("./stock_changed.json")!;
    const enveloppe = toEnvelope(ligneOutbox(charge(ligneStock(), type, delta, orderId)));
    expect(valider(enveloppe), `${type} : ${ajv.errorsText(valider.errors)}`).toBe(true);
  });

  it("une création de ligne vide reste conforme (0 disponible)", () => {
    const valider = ajv.getSchema("./stock_changed.json")!;
    const row = ligneStock({ quantity: 0, reserved: 0, available: 0 });
    const enveloppe = toEnvelope(ligneOutbox(charge(row, "RESTOCK", 0)));
    expect(valider(enveloppe), ajv.errorsText(valider.errors)).toBe(true);
  });

  it("est publié avec l'entrepôt pour clé de partition", () => {
    // Exigence du contrat (x-partition-key) : les mouvements d'un même entrepôt
    // restent ordonnés, sinon un taux de remplissage peut être recalculé à
    // l'envers.
    const message = toMessage(ligneOutbox(charge(ligneStock({ warehouse_id: 5 }), "RESERVE", 0, 1)));
    expect(message.key).toBe("3"); // aggregate_id de la ligne d'outbox
    expect(message.headers.event_type).toBe("stock_changed");
    expect(message.headers.event_id).toBe("d9e3f4a5-6b78-4c90-9d1e-3f4a5b6c7d8e");
  });

  it("refuse de publier un type d'événement sans contrat", () => {
    const ligne = { ...ligneOutbox({}), event_type: "stock_evaporated" };
    expect(() => toEnvelope(ligne)).toThrow(/sans contrat/);
  });

  it("occurred_at est l'heure d'ÉCRITURE en base, pas celle de la publication", () => {
    // C'est le temps métier : il alimente les fenêtres et le watermark de Spark.
    const ligne = ligneOutbox(charge(ligneStock(), "RESERVE", 0, 1));
    expect(toEnvelope(ligne).occurred_at).toBe("2026-12-07T10:14:32.602Z");
  });

  it("chaque type d'événement écrit par le Stock a un contrat", () => {
    const source = readFileSync(EVENTS_SOURCE, "utf8");
    const types = [...source.matchAll(/eventType:\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(types.length).toBeGreaterThan(0);
    for (const type of new Set(types)) {
      expect(ajv.getSchema(`./${type}.json`), `aucun contrat pour ${type}`).toBeDefined();
    }
  });

  it("traduit la raison stockée en base vers le vocabulaire du contrat", () => {
    expect(toMovementType("RESTOCK")).toBe("RESTOCK");
    expect(toMovementType("ADJUSTMENT")).toBe("ADJUST");
    expect(toMovementType("RETURN")).toBe("ADJUST");
    expect(toMovementType("INITIAL_LOAD")).toBe("ADJUST");
  });
});
