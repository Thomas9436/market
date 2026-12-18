import type { FastifyInstance } from "fastify";
import { decodeJwt } from "jose";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminPool,
  buildTestApp,
  cleanupTestData,
  demoPassword,
  TEST_EMAIL_SUFFIX,
} from "./setup.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let admin: Pool;
let adminToken: string;
let logisticsToken: string;
let serviceToken: string;

async function login(email: string, password: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`connexion ${email} impossible (${res.statusCode})`);
  return res.json().accessToken;
}

beforeAll(async () => {
  app = await buildTestApp();
  admin = adminPool();
  await cleanupTestData(admin);

  adminToken = await login("admin@market.test", demoPassword("DEMO_ADMIN_PASSWORD"));
  logisticsToken = await login("logistics@market.test", demoPassword("DEMO_LOGISTICS_PASSWORD"));

  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/token",
    payload: {
      grantType: "client_credentials",
      clientId: "svc-orders",
      clientSecret: demoPassword("SVC_ORDERS_CLIENT_SECRET"),
    },
  });
  serviceToken = res.json().accessToken;
});

afterAll(async () => {
  await cleanupTestData(admin);
  await admin.end();
  await app.close();
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
});

describe("POST /v1/auth/token", () => {
  it("émet un jeton court avec les scopes du compte technique", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/token",
      payload: {
        grantType: "client_credentials",
        clientId: "svc-orders",
        clientSecret: demoPassword("SVC_ORDERS_CLIENT_SECRET"),
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/auth/token", "post", 200, body);
    expect(body.expiresIn).toBeLessThanOrEqual(900);
    expect(body.scopes).toContain("inventory:reserve");

    const payload = decodeJwt(body.accessToken);
    expect(payload).toMatchObject({ sub: "svc-orders", roles: ["service_account"] });
    // Un compte technique n'a pas de refresh token : il redemande un jeton.
    expect(body.refreshToken).toBeUndefined();
  });

  it("refuse un mauvais secret et le trace", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/token",
      payload: { grantType: "client_credentials", clientId: "svc-orders", clientSecret: "x".repeat(32) },
    });
    expect(res.statusCode).toBe(401);

    const { rows } = await admin.query(
      `SELECT event FROM ops.app_logs
        WHERE service = 'auth-service' AND event = 'auth.service_token_denied'
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(rows[0]).toMatchObject({ event: "auth.service_token_denied" });
  });

  it("donne la même réponse pour un client inconnu", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/token",
      payload: { grantType: "client_credentials", clientId: "svc-inconnu", clientSecret: "x".repeat(32) },
    });
    expect(res.statusCode).toBe(401);
  });

  it("refuse un clientId hors format (400)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/token",
      payload: { grantType: "client_credentials", clientId: "PAS-VALIDE", clientSecret: "x".repeat(32) },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /.well-known/jwks.json", () => {
  it("publie la clé publique, sans jeton et sans partie privée", async () => {
    const res = await app.inject({ method: "GET", url: "/.well-known/jwks.json" });
    expect(res.statusCode).toBe(200);
    assertMatchesContract("/.well-known/jwks.json", "get", 200, res.json());
    expect(res.headers["cache-control"]).toContain("max-age");

    const key = res.json().keys[0];
    expect(key).toMatchObject({ kty: "RSA", alg: "RS256", use: "sig" });
    expect(key.d).toBeUndefined();
  });
});

describe("GET /v1/auth/verify (ForwardAuth)", () => {
  it("renvoie 200 et les en-têtes repris par la gateway", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/auth/verify",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-auth-sub"]).toBeTruthy();
    expect(res.headers["x-auth-roles"]).toBe("admin");
    assertMatchesContract("/v1/auth/verify", "get", 200, res.json());
  });

  it("renvoie 401 sans jeton, avec un jeton bricolé, ou avec un schéma inattendu", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/auth/verify" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/auth/verify",
          headers: { authorization: `Bearer ${adminToken.slice(0, -6)}AAAAAA` },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/auth/verify",
          headers: { authorization: `Token ${adminToken}` },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe("GET /v1/me", () => {
  it("renvoie les onglets autorisés pour un utilisateur", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${logisticsToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/me", "get", 200, body);
    expect(body.roles).toEqual(["logistics"]);
    expect(body.allowedTabs).toEqual(["overview", "orders", "catalog", "logistics"]);
    expect(body.allowedTabs).not.toContain("observability");
    expect(body.tokenExpiresAt).toBeTruthy();
  });

  it("ne donne aucun onglet à un compte technique", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${serviceToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sub: "svc-orders", email: null, allowedTabs: [] });
  });

  it("exige un jeton", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);
  });
});

describe("Administration (admin uniquement, tracée)", () => {
  const email = `nouvel.utilisateur${TEST_EMAIL_SUFFIX}`;

  it("refuse la création à un non-admin (403)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/users",
      headers: { authorization: `Bearer ${logisticsToken}` },
      payload: { email, fullName: "Nouvel Utilisateur", password: "MotDePasseAssezLong1", roles: ["analyst"] },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().requiredRoles).toEqual(["admin"]);
  });

  it("crée un utilisateur avec un mot de passe bcrypt et trace l'action", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/users",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { email, fullName: "Nouvel Utilisateur", password: "MotDePasseAssezLong1", roles: ["analyst"] },
    });
    expect(res.statusCode).toBe(201);
    assertMatchesContract("/v1/admin/users", "post", 201, res.json());
    expect(res.json()).toMatchObject({ email, roles: ["analyst"], isActive: true });

    const { rows } = await admin.query<{ password_hash: string }>(
      `SELECT password_hash FROM auth.users WHERE email = $1`,
      [email],
    );
    expect(rows[0]!.password_hash).toMatch(/^\$2[aby]\$\d{2}\$/);
    expect(rows[0]!.password_hash).not.toContain("MotDePasseAssezLong1");

    const logs = await admin.query(
      `SELECT event, user_sub, status_code FROM ops.app_logs
        WHERE service = 'auth-service' AND event = 'admin.user_created'
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(logs.rows[0]).toMatchObject({ event: "admin.user_created", status_code: 201 });
    // L'email du compte créé n'apparaît pas en clair dans le journal.
    const full = await admin.query<{ attributes: Record<string, unknown>; message: string }>(
      `SELECT attributes, message FROM ops.app_logs
        WHERE service = 'auth-service' AND event = 'admin.user_created'
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(JSON.stringify(full.rows[0])).not.toContain(email);
  });

  it("le nouvel utilisateur peut se connecter", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/auth/login",
      payload: { email, password: "MotDePasseAssezLong1" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.roles).toEqual(["analyst"]);
  });

  it("refuse un email déjà pris (409)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/users",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { email, fullName: "Doublon", password: "MotDePasseAssezLong1", roles: ["analyst"] },
    });
    expect(res.statusCode).toBe(409);
  });

  it("refuse un rôle inconnu (400, le contrat liste les rôles)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/users",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        email: `autre${TEST_EMAIL_SUFFIX}`,
        fullName: "Autre",
        password: "MotDePasseAssezLong1",
        roles: ["super_admin"],
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it("ajoute puis retire un rôle", async () => {
    const { rows } = await admin.query<{ user_id: string }>(
      `SELECT user_id FROM auth.users WHERE email = $1`,
      [email],
    );
    const userId = rows[0]!.user_id;

    const ajout = await app.inject({
      method: "POST",
      url: "/v1/admin/roles",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userId, mode: "add", roles: ["logistics"] },
    });
    expect(ajout.statusCode).toBe(200);
    assertMatchesContract("/v1/admin/roles", "post", 200, ajout.json());
    expect(ajout.json().roles.sort()).toEqual(["analyst", "logistics"]);

    const retrait = await app.inject({
      method: "POST",
      url: "/v1/admin/roles",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userId, mode: "remove", roles: ["logistics"] },
    });
    expect(retrait.statusCode).toBe(200);
    expect(retrait.json().roles).toEqual(["analyst"]);
  });

  it("refuse de laisser un utilisateur sans aucun rôle (409)", async () => {
    const { rows } = await admin.query<{ user_id: string }>(
      `SELECT user_id FROM auth.users WHERE email = $1`,
      [email],
    );
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/roles",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userId: rows[0]!.user_id, mode: "remove", roles: ["analyst"] },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().type).toContain("no-role-left");
  });

  it("renvoie 404 pour un utilisateur inconnu", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/roles",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userId: "00000000-0000-4000-8000-000000000000", roles: ["analyst"] },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("Sondes", () => {
  it("/ready vérifie la base ET la clé de signature", async () => {
    const res = await app.inject({ method: "GET", url: "/ready" });
    expect(res.statusCode).toBe(200);
    assertMatchesContract("/ready", "get", 200, res.json());
    expect(res.json().checks.signingKey.status).toBe("loaded");
  });
});
