import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Doubles } from "./doubles.js";
import { adminPool, buildTestApp, cleanupTestData, testKey } from "./setup.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let doubles: Doubles;
let admin: Pool;

const CLIENT = "CUS-0000001";

function passerCommande(body: Record<string, unknown>, key: string) {
  return app.inject({
    method: "POST",
    url: "/v1/orders",
    headers: { "idempotency-key": key },
    payload: body,
  });
}

const commandeSimple = {
  customerRef: CLIENT,
  channel: "WEB",
  shippingCity: "Paris",
  shippingRegion: "Île-de-France",
  items: [
    { productId: 1, quantity: 2 },
    { productId: 2, quantity: 1 },
  ],
};

beforeAll(async () => {
  ({ app, doubles } = await buildTestApp());
  admin = adminPool();
  await cleanupTestData(admin);
});

beforeEach(() => {
  doubles.stock.mode = "ok";
  doubles.payment.mode = "authorize";
  doubles.calls.length = 0;
});

afterAll(async () => {
  await cleanupTestData(admin);
  await admin.end();
  await app.close();
  await doubles.close();
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
});

describe("Saga complète — commande payée", () => {
  it("enchaîne catalogue, stock et paiement, et répond 201 PAID", async () => {
    const res = await passerCommande(commandeSimple, testKey("payee"));
    expect(res.statusCode).toBe(201);
    const body = res.json();
    assertMatchesContract("/v1/orders", "post", 201, body);

    // itemCount = nombre de LIGNES (2 ici, pour 3 articles au total)
    expect(body).toMatchObject({ status: "PAID", customerRef: CLIENT, currency: "EUR", itemCount: 2 });
    expect(body.orderRef).toMatch(/^ORD-\d{8}$/);
    expect(body.failureReason).toBeNull();
    expect(body.paymentId).toBeTruthy();
    expect(res.headers.location).toBe(`/v1/orders/${body.orderRef}`);

    // Les prix viennent du catalogue, pas du client.
    expect(body.items).toHaveLength(2);
    for (const item of body.items) {
      expect(item.unitPriceCents).toBeGreaterThan(0);
      expect(item.productNameSnapshot.length).toBeGreaterThan(0);
      expect(item.lineTotalCents).toBe(item.quantity * item.unitPriceCents);
      // L'entrepôt retenu par le Stock est reporté sur la ligne.
      expect(item.warehouseId).toBe(1);
    }
    expect(body.totalCents).toBe(
      body.items.reduce((s: number, i: { lineTotalCents: number }) => s + i.lineTotalCents, 0),
    );

    // Le montant envoyé au paiement est bien celui calculé côté serveur.
    const appelPaiement = doubles.calls.find((c) => c.path === "POST /v1/payments");
    expect(appelPaiement?.body).toMatchObject({ amountCents: body.totalCents });
  });

  it("écrit l'historique des statuts via le trigger", async () => {
    const creation = await passerCommande(
      { ...commandeSimple, items: [{ productId: 3, quantity: 1 }] },
      testKey("historique"),
    );
    const orderRef = creation.json().orderRef;

    const res = await app.inject({ method: "GET", url: `/v1/orders/${orderRef}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/orders/{orderRef}", "get", 200, body);

    expect(body.statusHistory.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      "STOCK_RESERVED",
      "PAID",
    ]);
    expect(body.statusHistory[0]).toMatchObject({ fromStatus: "PENDING", toStatus: "STOCK_RESERVED" });
  });

  it("écrit les événements order_created et order_paid dans l'outbox", async () => {
    const creation = await passerCommande(
      { ...commandeSimple, items: [{ productId: 4, quantity: 1 }] },
      testKey("outbox"),
    );
    const orderId = creation.json().orderId;

    const { rows } = await admin.query<{ event_type: string; published_at: Date | null }>(
      `SELECT event_type, published_at FROM orders.outbox WHERE aggregate_id = $1 ORDER BY created_at`,
      [orderId],
    );
    expect(rows.map((r) => r.event_type)).toEqual(["order_created", "order_paid"]);
    // Non publiés : c'est le relais vers Kafka qui le fera (étape ultérieure).
    expect(rows.every((r) => r.published_at === null)).toBe(true);
  });
});

describe("Saga avec paiement refusé — compensation", () => {
  it("répond 201 PAYMENT_FAILED et rend le stock", async () => {
    doubles.payment.mode = "refuse";

    const res = await passerCommande(
      { ...commandeSimple, items: [{ productId: 5, quantity: 1 }] },
      testKey("refus"),
    );
    expect(res.statusCode).toBe(201);
    const body = res.json();
    assertMatchesContract("/v1/orders", "post", 201, body);
    expect(body.status).toBe("PAYMENT_FAILED");
    expect(body.failureReason).toBe("amount_above_limit");

    // La compensation a bien été appelée.
    const release = doubles.calls.filter((c) => c.path.includes("/release"));
    expect(release).toHaveLength(1);

    const detail = await app.inject({ method: "GET", url: `/v1/orders/${body.orderRef}` });
    expect(detail.json().statusHistory.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      "STOCK_RESERVED",
      "PAYMENT_FAILED",
    ]);

    const { rows } = await admin.query<{ event_type: string }>(
      `SELECT event_type FROM orders.outbox WHERE aggregate_id = $1 ORDER BY created_at`,
      [body.orderId],
    );
    expect(rows.map((r) => r.event_type)).toEqual(["order_created", "payment_refused"]);
  });
});

describe("Stock insuffisant", () => {
  it("annule la commande et répond 409, sans rien réserver", async () => {
    doubles.stock.mode = "insufficient";

    const res = await passerCommande(
      { ...commandeSimple, items: [{ productId: 6, quantity: 5 }] },
      testKey("rupture"),
    );
    expect(res.statusCode).toBe(409);
    const body = res.json();
    assertMatchesContract("/v1/orders", "post", 409, body, "application/problem+json");
    expect(body.type).toContain("insufficient-stock");

    // La commande existe, mais annulée : on garde la trace de la tentative.
    const { rows } = await admin.query<{ status: string; failure_reason: string }>(
      `SELECT o.status, o.failure_reason
         FROM orders.orders o
         JOIN orders.idempotency_keys k
           ON k.order_id = o.order_id AND k.order_created_at = o.created_at
        WHERE k.idempotency_key = $1`,
      [testKey("rupture")],
    );
    expect(rows[0]).toMatchObject({ status: "CANCELLED", failure_reason: "insufficient_stock" });
    // Aucun paiement n'a été tenté.
    expect(doubles.calls.some((c) => c.path === "POST /v1/payments")).toBe(false);
  });
});

describe("Idempotence (draft-ietf-httpapi-idempotency-key-header)", () => {
  it("même clé + même corps = une seule commande, 200 au rejeu", async () => {
    const key = testKey("idem");
    const premier = await passerCommande(commandeSimple, key);
    expect(premier.statusCode).toBe(201);

    const rejeu = await passerCommande(commandeSimple, key);
    expect(rejeu.statusCode).toBe(200);
    assertMatchesContract("/v1/orders", "post", 200, rejeu.json());
    expect(rejeu.json().orderRef).toBe(premier.json().orderRef);

    const { rows } = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM orders.idempotency_keys WHERE idempotency_key = $1`,
      [key],
    );
    expect(Number(rows[0]!.n)).toBe(1);
    // Une seule réservation demandée au Stock.
    expect(doubles.calls.filter((c) => c.path === "POST /v1/inventory/reservations")).toHaveLength(1);
  });

  it("même clé + corps différent = 422", async () => {
    const key = testKey("conflit");
    await passerCommande(commandeSimple, key);
    const res = await passerCommande(
      { ...commandeSimple, items: [{ productId: 7, quantity: 5 }] },
      key,
    );
    expect(res.statusCode).toBe(422);
    assertMatchesContract("/v1/orders", "post", 422, res.json(), "application/problem+json");
    expect(res.json().type).toContain("idempotency-key-reuse");
  });

  it("en-tête absent = 400", async () => {
    const res = await app.inject({ method: "POST", url: "/v1/orders", payload: commandeSimple });
    expect(res.statusCode).toBe(400);
    expect(res.json().type).toContain("idempotency-key-missing");
  });
});

describe("Refus avant toute écriture", () => {
  it("client inconnu = 404", async () => {
    const res = await passerCommande({ ...commandeSimple, customerRef: "CUS-9999999" }, testKey("client"));
    expect(res.statusCode).toBe(404);
  });

  it("produit inconnu = 422", async () => {
    const res = await passerCommande(
      { ...commandeSimple, items: [{ productId: 99999, quantity: 1 }] },
      testKey("produit"),
    );
    expect(res.statusCode).toBe(422);
    expect(res.json().type).toContain("product-unavailable");
  });

  it("prix envoyé par le client = 400 (champ inconnu)", async () => {
    const res = await passerCommande(
      {
        ...commandeSimple,
        items: [{ productId: 1, quantity: 1, unitPriceCents: 1 }],
      },
      testKey("prix"),
    );
    expect(res.statusCode).toBe(400);
  });

  it("panier vide = 400", async () => {
    const res = await passerCommande({ ...commandeSimple, items: [] }, testKey("vide"));
    expect(res.statusCode).toBe(400);
  });

  it("plus de 50 articles au total = 400 avec un message clair", async () => {
    const res = await passerCommande(
      {
        ...commandeSimple,
        items: [
          { productId: 1, quantity: 30 },
          { productId: 2, quantity: 30 },
        ],
      },
      testKey("trop"),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().detail).toContain("50 articles");
  });
});
