import type { FastifyInstance } from "fastify";
import { decodeJwt } from "jose";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, buildTestApp, cleanupTestData, demoPassword } from "./setup.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let admin: Pool;

const ADMIN_EMAIL = "admin@market.test";
const LOGISTICS_EMAIL = "logistics@market.test";
const DISABLED_EMAIL = "ancien.stagiaire@market.test";

function login(email: string, password: string) {
  return app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password } });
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

describe("POST /v1/auth/login", () => {
  it("connecte un compte valide et renvoie un JWT RS256 de 15 min", async () => {
    const res = await login(ADMIN_EMAIL, demoPassword("DEMO_ADMIN_PASSWORD"));
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/auth/login", "post", 200, body);
    expect(body).toMatchObject({ tokenType: "Bearer", expiresIn: 900 });
    expect(body.user).toMatchObject({ email: ADMIN_EMAIL, roles: ["admin"] });

    const payload = decodeJwt(body.accessToken);
    expect(payload.sub).toBe(body.user.sub);
    expect(payload.roles).toEqual(["admin"]);
    // Rien de sensible dans le jeton : pas d'email, pas de nom.
    expect(JSON.stringify(payload)).not.toContain(ADMIN_EMAIL);
    expect(JSON.stringify(payload)).not.toContain("Alex");
  });

  it("remet le compteur d'échecs à zéro et horodate la connexion", async () => {
    await login(ADMIN_EMAIL, "MauvaisMotDePasse!1");
    await login(ADMIN_EMAIL, demoPassword("DEMO_ADMIN_PASSWORD"));

    const { rows } = await admin.query<{ failed_logins: number; last_login_at: Date | null }>(
      `SELECT failed_logins, last_login_at FROM auth.users WHERE email = $1`,
      [ADMIN_EMAIL],
    );
    expect(rows[0]!.failed_logins).toBe(0);
    expect(rows[0]!.last_login_at).not.toBeNull();
  });

  it("renvoie exactement la même réponse pour un email inconnu et un mot de passe faux", async () => {
    const inconnu = await login("personne.nexiste.pas@market.test", "MauvaisMotDePasse!1");
    const mauvais = await login(LOGISTICS_EMAIL, "MauvaisMotDePasse!1");

    expect(inconnu.statusCode).toBe(401);
    expect(mauvais.statusCode).toBe(401);
    // Corps strictement identique au traceId près : rien ne distingue les deux cas.
    const normalise = (res: typeof inconnu) => ({ ...res.json(), traceId: undefined });
    expect(normalise(inconnu)).toEqual(normalise(mauvais));
    assertMatchesContract("/v1/auth/login", "post", 401, inconnu.json(), "application/problem+json");
  });

  it("traite un compte désactivé comme un mot de passe faux (401, pas 403)", async () => {
    const res = await login(DISABLED_EMAIL, demoPassword("DEMO_ANALYST_PASSWORD"));
    expect(res.statusCode).toBe(401);
    expect(res.json().type).toContain("invalid-credentials");
  });

  it("verrouille après 5 échecs : 429 + Retry-After, sans révéler l'état du compte", async () => {
    const email = LOGISTICS_EMAIL;
    await admin.query(`UPDATE auth.users SET failed_logins = 0, locked_until = NULL WHERE email = $1`, [
      email,
    ]);

    const codes: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      codes.push((await login(email, "MauvaisMotDePasse!1")).statusCode);
    }
    expect(codes).toEqual([401, 401, 401, 401, 429]);

    // Même avec le BON mot de passe, le compte reste verrouillé.
    const bonMotDePasse = await login(email, demoPassword("DEMO_LOGISTICS_PASSWORD"));
    expect(bonMotDePasse.statusCode).toBe(429);
    expect(Number(bonMotDePasse.headers["retry-after"])).toBeGreaterThan(0);
    assertMatchesContract(
      "/v1/auth/login",
      "post",
      429,
      bonMotDePasse.json(),
      "application/problem+json",
    );
    // Le corps ne contient aucune date de déverrouillage.
    expect(JSON.stringify(bonMotDePasse.json())).not.toContain("lockedUntil");

    const { rows } = await admin.query<{ locked_until: Date | null }>(
      `SELECT locked_until FROM auth.users WHERE email = $1`,
      [email],
    );
    expect(rows[0]!.locked_until).not.toBeNull();

    await admin.query(`UPDATE auth.users SET failed_logins = 0, locked_until = NULL WHERE email = $1`, [
      email,
    ]);
    expect((await login(email, demoPassword("DEMO_LOGISTICS_PASSWORD"))).statusCode).toBe(200);
  });

  it("trace le verrouillage dans ops.app_logs, pas dans la réponse", async () => {
    const { rows } = await admin.query(
      `SELECT event, status_code FROM ops.app_logs
        WHERE service = 'auth-service' AND event = 'auth.account_locked'
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(rows[0]).toMatchObject({ event: "auth.account_locked", status_code: 429 });
  });

  it("refuse un email mal formé (400, validation du contrat)", async () => {
    const res = await login("pas-un-email", "MotDePasseAssezLong1");
    expect(res.statusCode).toBe(400);
  });

  it("refuse un mot de passe trop court sans toucher à la base", async () => {
    const res = await login(ADMIN_EMAIL, "court");
    expect(res.statusCode).toBe(400);
  });
});

describe("Cycle refresh / logout", () => {
  it("fait tourner le refresh token et révoque l'ancien", async () => {
    const session = (await login(ADMIN_EMAIL, demoPassword("DEMO_ADMIN_PASSWORD"))).json();

    const refreshed = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: session.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    assertMatchesContract("/v1/auth/refresh", "post", 200, refreshed.json());
    expect(refreshed.json().refreshToken).not.toBe(session.refreshToken);

    const rejeu = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: session.refreshToken },
    });
    expect(rejeu.statusCode).toBe(401);
  });

  it("révoque TOUTES les sessions quand un refresh token est rejoué", async () => {
    const premiere = (await login(ADMIN_EMAIL, demoPassword("DEMO_ADMIN_PASSWORD"))).json();
    const seconde = (await login(ADMIN_EMAIL, demoPassword("DEMO_ADMIN_PASSWORD"))).json();

    // On consomme le premier jeton, puis on le rejoue : signe d'un vol.
    await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: premiere.refreshToken },
    });
    const rejeu = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: premiere.refreshToken },
    });
    expect(rejeu.statusCode).toBe(401);

    // L'autre session est coupée elle aussi.
    const autreSession = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: seconde.refreshToken },
    });
    expect(autreSession.statusCode).toBe(401);

    const { rows } = await admin.query(
      `SELECT event FROM ops.app_logs
        WHERE service = 'auth-service' AND event = 'auth.refresh_reuse'
        ORDER BY ts DESC LIMIT 1`,
    );
    expect(rows[0]).toMatchObject({ event: "auth.refresh_reuse" });
  });

  it("déconnecte (204) et reste idempotent, même sur un jeton inconnu", async () => {
    const session = (await login(ADMIN_EMAIL, demoPassword("DEMO_ADMIN_PASSWORD"))).json();

    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/auth/logout",
          payload: { refreshToken: session.refreshToken },
        })
      ).statusCode,
    ).toBe(204);

    // Rejeu et jeton inconnu : 204 aussi, on ne révèle pas si le jeton existait.
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/auth/logout",
          payload: { refreshToken: session.refreshToken },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/auth/logout",
          payload: { refreshToken: "0".repeat(64) },
        })
      ).statusCode,
    ).toBe(204);

    // Après déconnexion, le refresh ne fonctionne plus.
    const apres = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: session.refreshToken },
    });
    expect(apres.statusCode).toBe(401);
  });
});
