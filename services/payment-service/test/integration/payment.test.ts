import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, buildTestApp, cleanupTestData, testKey, testOrderId } from "./setup.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let admin: Pool;

const CARTE = { method: "CARD" as const, cardLast4: "4242" };

async function payer(body: Record<string, unknown>, key: string) {
  return app.inject({
    method: "POST",
    url: "/v1/payments",
    headers: { "idempotency-key": key },
    payload: body,
  });
}

beforeAll(async () => {
  app = await buildTestApp();
  admin = adminPool();
  await cleanupTestData(admin);
});

afterAll(async () => {
  await cleanupTestData(admin);
  await admin.end();
  await app.close();
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
});

describe("POST /v1/payments", () => {
  it("autorise un paiement sous la limite (201 AUTHORIZED)", async () => {
    const res = await payer({ orderId: testOrderId(1), amountCents: 4990, ...CARTE }, testKey("ok-1"));
    expect(res.statusCode).toBe(201);
    const body = res.json();
    assertMatchesContract("/v1/payments", "post", 201, body);
    expect(body).toMatchObject({ status: "AUTHORIZED", amountCents: 4990, currency: "EUR" });
    expect(body.failureReason).toBeNull();
    expect(body.providerRef).toMatch(/^PSP-/);
    expect(res.headers.location).toBe(`/v1/payments/${body.paymentId}`);
  });

  it("refuse au-dessus de 20000 centimes, mais avec un 201 (refus métier, pas erreur)", async () => {
    const res = await payer({ orderId: testOrderId(2), amountCents: 25000, ...CARTE }, testKey("refus-1"));
    expect(res.statusCode).toBe(201);
    const body = res.json();
    assertMatchesContract("/v1/payments", "post", 201, body);
    expect(body.status).toBe("REFUSED");
    expect(body.failureReason).toBe("amount_above_limit");
    expect(body.providerRef).toBeNull();
  });

  it("accepte exactement la limite (20000) et refuse un centime de plus", async () => {
    const limite = await payer(
      { orderId: testOrderId(3), amountCents: 20000, ...CARTE },
      testKey("limite-ok"),
    );
    expect(limite.json().status).toBe("AUTHORIZED");

    const unCentimeDePlus = await payer(
      { orderId: testOrderId(4), amountCents: 20001, ...CARTE },
      testKey("limite-ko"),
    );
    expect(unCentimeDePlus.json().status).toBe("REFUSED");
  });

  it("est idempotent : même clé + même corps = 200 et un seul paiement", async () => {
    const body = { orderId: testOrderId(5), amountCents: 1500, ...CARTE };
    const premier = await payer(body, testKey("idem-1"));
    expect(premier.statusCode).toBe(201);

    const rejeu = await payer(body, testKey("idem-1"));
    expect(rejeu.statusCode).toBe(200);
    assertMatchesContract("/v1/payments", "post", 200, rejeu.json());
    expect(rejeu.json().paymentId).toBe(premier.json().paymentId);

    const { rows } = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM payments.payments WHERE idempotency_key = $1`,
      [testKey("idem-1")],
    );
    expect(Number(rows[0]!.n)).toBe(1);
  });

  it("refuse la même clé avec un corps différent (422)", async () => {
    await payer({ orderId: testOrderId(6), amountCents: 1000, ...CARTE }, testKey("conflit"));
    const res = await payer({ orderId: testOrderId(6), amountCents: 9999, ...CARTE }, testKey("conflit"));
    expect(res.statusCode).toBe(422);
    assertMatchesContract("/v1/payments", "post", 422, res.json(), "application/problem+json");
    expect(res.json().type).toContain("idempotency-key-reuse");
  });

  it("exige l'en-tête Idempotency-Key (400)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/payments",
      payload: { orderId: testOrderId(7), amountCents: 1000, ...CARTE },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().type).toContain("idempotency-key-missing");
  });

  it("deux requêtes SIMULTANÉES avec la même clé ne débitent qu'une fois", async () => {
    const body = { orderId: testOrderId(8), amountCents: 2500, ...CARTE };
    const [a, b] = await Promise.all([payer(body, testKey("course")), payer(body, testKey("course"))]);

    const codes = [a.statusCode, b.statusCode];
    // Une requête encaisse (201), l'autre lit le résultat (200) ou tombe pendant
    // le traitement (409). Dans tous les cas : un seul paiement en base.
    expect(codes).toContain(201);
    const autre = codes.find((c) => c !== 201) ?? codes[1];
    expect([200, 409]).toContain(autre);

    const { rows } = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM payments.payments WHERE idempotency_key = $1`,
      [testKey("course")],
    );
    expect(Number(rows[0]!.n)).toBe(1);
  });

  it("rejette un numéro de carte complet (400, validation du contrat)", async () => {
    const res = await payer(
      { orderId: testOrderId(9), amountCents: 1000, method: "CARD", cardLast4: "4242424242424242" },
      testKey("carte"),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().type).toContain("validation-error");
  });

  it("rejette une devise autre que l'euro", async () => {
    const res = await payer(
      { orderId: testOrderId(10), amountCents: 1000, currency: "USD", ...CARTE },
      testKey("devise"),
    );
    expect(res.statusCode).toBe(400);
  });

  it("rejette un montant nul ou négatif", async () => {
    for (const amountCents of [0, -500]) {
      const res = await payer({ orderId: testOrderId(11), amountCents, ...CARTE }, testKey(`montant${amountCents}`));
      expect(res.statusCode).toBe(400);
    }
  });
});

describe("GET /v1/payments", () => {
  it("filtre par commande", async () => {
    const orderId = testOrderId(20);
    await payer({ orderId, amountCents: 1200, ...CARTE }, testKey("liste-1"));

    const res = await app.inject({ method: "GET", url: `/v1/payments?orderId=${orderId}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/payments", "get", 200, body);
    expect(body.total).toBe(1);
    expect(body.items[0].orderId).toBe(orderId);
  });

  it("filtre par statut", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/payments?status=REFUSED&limit=5" });
    expect(res.statusCode).toBe(200);
    for (const p of res.json().items) expect(p.status).toBe("REFUSED");
  });

  it("refuse un statut inconnu (400)", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/payments?status=PEUT_ETRE" });
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /v1/payments/{paymentId}", () => {
  it("renvoie le paiement", async () => {
    const cree = await payer({ orderId: testOrderId(30), amountCents: 700, ...CARTE }, testKey("detail"));
    const id = cree.json().paymentId;

    const res = await app.inject({ method: "GET", url: `/v1/payments/${id}` });
    expect(res.statusCode).toBe(200);
    assertMatchesContract("/v1/payments/{paymentId}", "get", 200, res.json());
    expect(res.json().paymentId).toBe(id);
  });

  it("renvoie 404 pour un identifiant inconnu", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/payments/00000000-0000-4000-8000-000000000000",
    });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
  });

  it("refuse un identifiant qui n'est pas un UUID (400)", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/payments/pas-un-uuid" });
    expect(res.statusCode).toBe(400);
  });
});

describe("POST /v1/payments/{paymentId}/refund", () => {
  it("rembourse un paiement autorisé, et reste idempotent", async () => {
    const cree = await payer({ orderId: testOrderId(40), amountCents: 3300, ...CARTE }, testKey("remb"));
    const id = cree.json().paymentId;

    const res = await app.inject({
      method: "POST",
      url: `/v1/payments/${id}/refund`,
      payload: { reason: "order_cancelled" },
    });
    expect(res.statusCode).toBe(200);
    assertMatchesContract("/v1/payments/{paymentId}/refund", "post", 200, res.json());
    expect(res.json().status).toBe("REFUNDED");
    expect(res.json().refundedAt).toBeTruthy();

    const rejeu = await app.inject({ method: "POST", url: `/v1/payments/${id}/refund` });
    expect(rejeu.statusCode).toBe(200);
    expect(rejeu.json().status).toBe("REFUNDED");
  });

  it("refuse de rembourser un paiement refusé (409)", async () => {
    const refuse = await payer(
      { orderId: testOrderId(41), amountCents: 30000, ...CARTE },
      testKey("remb-refus"),
    );
    const id = refuse.json().paymentId;

    const res = await app.inject({ method: "POST", url: `/v1/payments/${id}/refund` });
    expect(res.statusCode).toBe(409);
    assertMatchesContract(
      "/v1/payments/{paymentId}/refund",
      "post",
      409,
      res.json(),
      "application/problem+json",
    );
    expect(res.json().type).toContain("invalid-state");
  });
});

describe("Sondes", () => {
  it("/health et /ready répondent", async () => {
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
    assertMatchesContract("/health", "get", 200, health.json());
    expect(health.json().service).toBe("payment-service");

    const ready = await app.inject({ method: "GET", url: "/ready" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().checks.postgres.status).toBe("up");
  });

  it("/metrics expose le compteur de paiements", async () => {
    const res = await app.inject({ method: "GET", url: "/metrics" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("payment_outcomes_total");
  });
});
