import type { FastifyInstance } from "fastify";
import { exportSPKI, generateKeyPair, SignJWT } from "jose";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, assertStockInvariant, cleanupTestData, configureTestEnv, testOrderId } from "./setup.js";

const ISSUER = "market-auth";
const AUDIENCE = "market";

let app: FastifyInstance;
let admin: Pool;
let signer: (roles: string[], options?: { expired?: boolean; issuer?: string; sub?: string }) => Promise<string>;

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
      .setIssuer(options.issuer ?? ISSUER)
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
  await assertStockInvariant(admin);
  await admin.end();
  await app.close();
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
  const { resetVerifier } = await import("../../src/security/jwt.js");
  resetVerifier();
});

describe("401 — authentification", () => {
  it("refuse une requête sans jeton", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/warehouses" });
    expect(res.statusCode).toBe(401);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json().type).toContain("unauthorized");
  });

  it("refuse un en-tête Authorization mal formé", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: "Token abc" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("refuse un jeton expiré", async () => {
    const token = await signer(["admin"], { expired: true });
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("refuse un jeton d'un autre émetteur (signature valide mais issuer faux)", async () => {
    const token = await signer(["admin"], { issuer: "pirate" });
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("refuse un jeton bricolé (signature invalide)", async () => {
    const vrai = await signer(["admin"]);
    const falsifie = `${vrai.slice(0, -6)}AAAAAA`;
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: `Bearer ${falsifie}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("laisse passer les routes publiques sans jeton", async () => {
    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/ready" })).statusCode).toBe(200);
  });
});

describe("403 — autorisation (rôles lus dans le contrat)", () => {
  it("un analyst peut lire les entrepôts", async () => {
    const token = await signer(["analyst"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it("un analyst ne peut PAS réserver du stock", async () => {
    const token = await signer(["analyst"]);
    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      headers: { authorization: `Bearer ${token}` },
      payload: { orderId: testOrderId(30), items: [{ productId: 1, quantity: 1 }] },
    });
    expect(res.statusCode).toBe(403);
    const body = res.json();
    expect(body.type).toContain("forbidden");
    expect(body.detail).toContain("admin");
    expect(body.requiredRoles).toEqual(["admin", "service_account"]);
  });

  it("un catalog_manager ne peut PAS lire les entrepôts (conforme au sujet)", async () => {
    const token = await signer(["catalog_manager"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("un service_account ne peut PAS lire les entrepôts non plus", async () => {
    const token = await signer(["service_account"]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("un service_account PEUT réserver (c'est la saga qui appelle)", async () => {
    const token = await signer(["service_account"], { sub: "svc-orders" });
    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      headers: { authorization: `Bearer ${token}` },
      payload: { orderId: testOrderId(31), items: [{ productId: 1, quantity: 1 }] },
    });
    expect(res.statusCode).toBe(201);
  });

  it("un logistics peut ajuster le stock mais pas créer une ligne", async () => {
    const token = await signer(["logistics"]);
    const creation = await app.inject({
      method: "POST",
      url: "/v1/inventory",
      headers: { authorization: `Bearer ${token}` },
      payload: { productId: 99920, warehouseId: 1, quantity: 5 },
    });
    expect(creation.statusCode).toBe(403);

    const ajustement = await app.inject({
      method: "PUT",
      url: "/v1/inventory/1",
      headers: { authorization: `Bearer ${token}` },
      payload: { warehouseId: 1, quantity: 10 },
    });
    expect(ajustement.statusCode).toBe(428);
  });

  it("un jeton sans rôle est refusé (401, pas 403)", async () => {
    const token = await signer([]);
    const res = await app.inject({
      method: "GET",
      url: "/v1/warehouses",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("Traçabilité des refus dans ops.app_logs", () => {
  it("écrit chaque 401 et chaque 403 dans ops.app_logs avec utilisateur et action", async () => {
    const avant = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ops.app_logs
        WHERE service = 'stock-service' AND event IN ('auth.unauthorized', 'auth.forbidden')`,
    );

    await app.inject({ method: "GET", url: "/v1/warehouses" });
    const token = await signer(["analyst"], { sub: "u-analyste-test" });
    await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      headers: { authorization: `Bearer ${token}` },
      payload: { orderId: testOrderId(32), items: [{ productId: 1, quantity: 1 }] },
    });

    await new Promise((r) => setTimeout(r, 300));

    const apres = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ops.app_logs
        WHERE service = 'stock-service' AND event IN ('auth.unauthorized', 'auth.forbidden')`,
    );
    expect(Number(apres.rows[0]!.n)).toBeGreaterThanOrEqual(Number(avant.rows[0]!.n) + 2);

    const { rows } = await admin.query(
      `SELECT event, user_sub, user_roles, http_method, http_path, status_code
         FROM ops.app_logs
        WHERE service = 'stock-service' AND event = 'auth.forbidden' AND user_sub = 'u-analyste-test'
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(rows[0]).toMatchObject({
      event: "auth.forbidden",
      user_sub: "u-analyste-test",
      user_roles: ["analyst"],
      http_method: "POST",
      http_path: "/v1/inventory/reservations",
      status_code: 403,
    });
  });
});
