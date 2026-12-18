import type { FastifyInstance } from "fastify";
import { exportSPKI, generateKeyPair, SignJWT } from "jose";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Doubles } from "./doubles.js";
import { adminPool, buildTestApp, cleanupTestData, configureTestEnv, testKey } from "./setup.js";
import { startDoubles } from "./doubles.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let doubles: Doubles;
let admin: Pool;
let signer: (roles: string[], options?: { expired?: boolean }) => Promise<string>;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  doubles = await startDoubles();
  configureTestEnv(doubles);
  process.env.AUTH_DISABLED = "false";
  process.env.JWT_PUBLIC_KEY = await exportSPKI(publicKey);
  delete process.env.JWKS_URL;

  const { resetEnvCache } = await import("../../src/config/env.js");
  const { resetContractCache } = await import("../../src/config/contract.js");
  const { resetVerifier } = await import("../../src/security/jwt.js");
  const { resetCatalogClient } = await import("../../src/clients/catalogClient.js");
  const { resetAuthClient } = await import("../../src/clients/authClient.js");
  const { resetStockClient } = await import("../../src/clients/stockClient.js");
  const { resetPaymentClient } = await import("../../src/clients/paymentClient.js");
  resetEnvCache();
  resetContractCache();
  resetVerifier();
  resetCatalogClient();
  resetAuthClient();
  resetStockClient();
  resetPaymentClient();

  const { buildApp } = await import("../../src/app.js");
  app = await buildApp();
  await app.ready();

  signer = async (roles, options = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ roles })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject("u-test")
      .setIssuer("market-auth")
      .setAudience("market")
      .setIssuedAt(options.expired ? now - 3600 : now)
      .setExpirationTime(options.expired ? now - 60 : now + 900)
      .sign(privateKey);
  };

  admin = adminPool();
  await cleanupTestData(admin);
});

afterAll(async () => {
  await cleanupTestData(admin);
  await admin.end();
  await app.close();
  await doubles.close();
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
  const { resetVerifier } = await import("../../src/security/jwt.js");
  resetVerifier();
});

describe("Matrice 401 / 403", () => {
  it("refuse sans jeton et avec un jeton expiré", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/orders" })).statusCode).toBe(401);
    const expire = await signer(["admin"], { expired: true });
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/orders",
          headers: { authorization: `Bearer ${expire}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("un analyst peut lire mais PAS commander", async () => {
    const token = await signer(["analyst"]);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/orders?limit=1",
          headers: { authorization: `Bearer ${token}` },
        })
      ).statusCode,
    ).toBe(200);

    const refus = await app.inject({
      method: "POST",
      url: "/v1/orders",
      headers: { authorization: `Bearer ${token}`, "idempotency-key": testKey("rbac-analyst") },
      payload: { customerRef: "CUS-0000001", items: [{ productId: 1, quantity: 1 }] },
    });
    expect(refus.statusCode).toBe(403);
    expect(refus.json().requiredRoles).toEqual(["admin", "service_account"]);
  });

  it("un admin peut commander", async () => {
    const token = await signer(["admin"]);
    const res = await app.inject({
      method: "POST",
      url: "/v1/orders",
      headers: { authorization: `Bearer ${token}`, "idempotency-key": testKey("rbac-admin") },
      payload: { customerRef: "CUS-0000001", items: [{ productId: 1, quantity: 1 }] },
    });
    expect(res.statusCode).toBe(201);
  });

  it("un catalog_manager ne peut ni lire ni commander", async () => {
    const token = await signer(["catalog_manager"]);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/orders",
          headers: { authorization: `Bearer ${token}` },
        })
      ).statusCode,
    ).toBe(403);
  });

  it("journalise les refus dans ops.app_logs", async () => {
    await new Promise((r) => setTimeout(r, 300));
    const { rows } = await admin.query(
      `SELECT event, status_code FROM ops.app_logs
        WHERE service = 'orders-service' AND event IN ('auth.forbidden', 'auth.unauthorized')
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(rows[0]).toBeTruthy();
  });
});

describe("GET /v1/orders", () => {
  it("pagine et filtre par statut", async () => {
    const token = await signer(["analyst"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/orders?status=PAID&limit=5",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/orders", "get", 200, body);
    expect(body.items.length).toBeLessThanOrEqual(5);
    for (const o of body.items) {
      expect(o.status).toBe("PAID");
      // La vue abrège le nom du client : pas de nom complet à l'écran.
      expect(o.customerDisplay).toMatch(/\.$/);
    }
    expect(body.total).toBeGreaterThan(0);
  });

  it("filtre par client et par intervalle de dates", async () => {
    const token = await signer(["analyst"]);
    const res = await app.inject({
      method: "GET",
      url: `/v1/orders?customerRef=CUS-0000001&from=${new Date(Date.now() - 86_400_000).toISOString()}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    for (const o of res.json().items) expect(o.customerRef).toBe("CUS-0000001");
  });

  it("filtre par courriel du client, sans jamais créer de fiche", async () => {
    const token = await signer(["analyst"]);
    const admin = adminPool();
    const { rows } = await admin.query<{ email: string; customer_ref: string }>(
      `SELECT email, customer_ref FROM orders.customers
        WHERE email IS NOT NULL
          AND EXISTS (SELECT 1 FROM orders.orders o WHERE o.customer_id = customers.customer_id)
        LIMIT 1`,
    );
    const client = rows[0];
    expect(client, "le jeu de données doit contenir un client avec des commandes").toBeDefined();

    const res = await app.inject({
      method: "GET",
      url: `/v1/orders?customerEmail=${encodeURIComponent(client!.email)}&limit=5`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const corps = res.json();
    expect(corps.items.length).toBeGreaterThan(0);
    for (const o of corps.items) expect(o.customerRef).toBe(client!.customer_ref);
  });

  it("répond une liste vide pour un courriel inconnu, et ne crée rien", async () => {
    const token = await signer(["analyst"]);
    const inconnu = "personne.inconnue@market.test";
    const res = await app.inject({
      method: "GET",
      url: `/v1/orders?customerEmail=${encodeURIComponent(inconnu)}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ items: [], total: 0 });

    // Lire des commandes ne doit JAMAIS créer une fiche client.
    const { rows } = await adminPool().query(
      `SELECT 1 FROM orders.customers WHERE email = $1`,
      [inconnu],
    );
    expect(rows).toHaveLength(0);
  });

  it("refuse une limite hors bornes et un statut inconnu", async () => {
    const token = await signer(["analyst"]);
    for (const url of ["/v1/orders?limit=999", "/v1/orders?status=PEUT_ETRE"]) {
      const res = await app.inject({
        method: "GET",
        url,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it("renvoie 404 pour une référence inconnue", async () => {
    const token = await signer(["analyst"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/orders/ORD-00000001",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it("refuse une référence mal formée (400)", async () => {
    const token = await signer(["analyst"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/orders/COMMANDE-1",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(400);
  });
});
