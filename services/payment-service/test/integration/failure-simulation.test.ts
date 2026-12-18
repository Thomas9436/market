import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, cleanupTestData, configureTestEnv, testKey, testOrderId } from "./setup.js";

// PAYMENT_LATENCY_MS et PAYMENT_FAILURE_RATE servent à éprouver le timeout, le
// retry et le circuit breaker du service Commandes. On vérifie ici que la panne
// simulée produit bien un 503 (et pas un faux refus métier), et qu'elle ne
// laisse pas de paiement encaissé derrière elle.
let app: FastifyInstance;
let admin: Pool;

beforeAll(async () => {
  configureTestEnv();
  process.env.PAYMENT_FAILURE_RATE = "1";
  process.env.PAYMENT_LATENCY_MS = "0";

  const { resetEnvCache } = await import("../../src/config/env.js");
  const { resetContractCache } = await import("../../src/config/contract.js");
  resetEnvCache();
  resetContractCache();

  const { buildApp } = await import("../../src/app.js");
  app = await buildApp();
  await app.ready();

  admin = adminPool();
  await cleanupTestData(admin);
});

afterAll(async () => {
  await cleanupTestData(admin);
  await admin.end();
  await app.close();
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
  process.env.PAYMENT_FAILURE_RATE = "0";
});

describe("panne du prestataire simulée", () => {
  it("renvoie 503 avec Retry-After, et aucun paiement autorisé", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/payments",
      headers: { "idempotency-key": testKey("panne") },
      payload: { orderId: testOrderId(60), amountCents: 1000, method: "CARD" },
    });
    expect(res.statusCode).toBe(503);
    expect(res.headers["retry-after"]).toBeTruthy();
    expect(res.json().type).toContain("payment-provider-unavailable");

    const { rows } = await admin.query<{ status: string }>(
      `SELECT status FROM payments.payments WHERE idempotency_key = $1`,
      [testKey("panne")],
    );
    // La tentative reste PENDING : rien n'a été encaissé, et la clé sera
    // libérée après PAYMENT_PENDING_TIMEOUT_S.
    expect(rows[0]?.status).toBe("PENDING");
  });

  it("un refus métier n'est PAS affecté par la panne simulée (pas d'appel prestataire)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/payments",
      headers: { "idempotency-key": testKey("panne-refus") },
      payload: { orderId: testOrderId(61), amountCents: 99999, method: "CARD" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe("REFUSED");
    expect(res.json().failureReason).toBe("amount_above_limit");
  });
});
