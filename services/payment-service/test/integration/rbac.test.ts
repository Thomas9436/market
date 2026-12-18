import type { FastifyInstance } from "fastify";
import { exportSPKI, generateKeyPair, SignJWT } from "jose";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, cleanupTestData, configureTestEnv, testKey, testOrderId } from "./setup.js";

const ISSUER = "market-auth";
const AUDIENCE = "market";

let app: FastifyInstance;
let admin: Pool;
let signer: (roles: string[], options?: { expired?: boolean; sub?: string }) => Promise<string>;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");

  configureTestEnv();
  process.env.AUTH_DISABLED = "false";
  process.env.JWT_PUBLIC_KEY = await exportSPKI(publicKey);
  delete process.env.JWKS_URL;
  process.env.JWT_ISSUER = ISSUER;
  process.env.JWT_AUDIENCE = AUDIENCE;

  const { resetEnvCache } = await import("../../src/config/env.js");
  const { resetContractCache } = await import("../../src/config/contract.js");
  const { resetVerifier } = await import("../../src/security/jwt.js");
  resetEnvCache();
  resetContractCache();
  resetVerifier();

  const { buildApp } = await import("../../src/app.js");
  app = await buildApp();
  await app.ready();

  signer = async (roles, options = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ roles })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(options.sub ?? "u-test")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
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
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
  const { resetVerifier } = await import("../../src/security/jwt.js");
  resetVerifier();
});

describe("401", () => {
  it("refuse sans jeton", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/payments" });
    expect(res.statusCode).toBe(401);
  });

  it("refuse un jeton expiré", async () => {
    const token = await signer(["admin"], { expired: true });
    const res = await app.inject({
      method: "GET",
      url: "/v1/payments",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("laisse passer /health et /ready", async () => {
    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/ready" })).statusCode).toBe(200);
  });
});

describe("403 — un paiement est une donnée financière", () => {
  it("un analyst ne peut PAS lire les paiements", async () => {
    const token = await signer(["analyst"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/payments",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().requiredRoles).toEqual(["admin", "service_account"]);
  });

  it("un logistics ne peut PAS encaisser", async () => {
    const token = await signer(["logistics"]);
    const res = await app.inject({
      method: "POST",
      url: "/v1/payments",
      headers: { authorization: `Bearer ${token}`, "idempotency-key": testKey("rbac-logistics") },
      payload: { orderId: testOrderId(50), amountCents: 1000, method: "CARD" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("un service_account PEUT encaisser (c'est la saga qui appelle)", async () => {
    const token = await signer(["service_account"], { sub: "svc-orders" });
    const res = await app.inject({
      method: "POST",
      url: "/v1/payments",
      headers: { authorization: `Bearer ${token}`, "idempotency-key": testKey("rbac-svc") },
      payload: { orderId: testOrderId(51), amountCents: 1000, method: "CARD" },
    });
    expect(res.statusCode).toBe(201);
  });

  it("un admin peut lire", async () => {
    const token = await signer(["admin"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/payments?limit=1",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("Traçabilité des refus dans ops.app_logs", () => {
  it("journalise les 401 et 403 avec utilisateur et action", async () => {
    const token = await signer(["analyst"], { sub: "u-analyste-paiement" });
    await app.inject({
      method: "GET",
      url: "/v1/payments",
      headers: { authorization: `Bearer ${token}` },
    });
    await new Promise((r) => setTimeout(r, 300));

    const { rows } = await admin.query(
      `SELECT event, user_sub, user_roles, http_method, http_path, status_code
         FROM ops.app_logs
        WHERE service = 'payment-service' AND event = 'auth.forbidden'
          AND user_sub = 'u-analyste-paiement'
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(rows[0]).toMatchObject({
      event: "auth.forbidden",
      user_sub: "u-analyste-paiement",
      user_roles: ["analyst"],
      http_method: "GET",
      status_code: 403,
    });
  });
});
