import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

const base = { PG_SVC_INVENTORY_PASSWORD: "secret", JWKS_URL: "http://auth:3000/.well-known/jwks.json" };

describe("loadEnv()", () => {
  it("applique les valeurs par défaut", () => {
    const env = loadEnv({ ...base } as NodeJS.ProcessEnv);
    expect(env.PORT).toBe(3000);
    expect(env.SERVICE_NAME).toBe("stock-service");
    expect(env.AUTH_DISABLED).toBe(false);
    expect(env.RESERVATION_TTL_MINUTES).toBe(15);
  });

  it("refuse de démarrer sans mot de passe de base", () => {
    expect(() => loadEnv({ JWKS_URL: base.JWKS_URL } as NodeJS.ProcessEnv)).toThrow(
      /PG_SVC_INVENTORY_PASSWORD/,
    );
  });

  it("refuse de démarrer sans moyen de vérifier les jetons", () => {
    expect(() =>
      loadEnv({ PG_SVC_INVENTORY_PASSWORD: "secret" } as NodeJS.ProcessEnv),
    ).toThrow(/JWKS_URL/);
  });

  it("interdit AUTH_DISABLED en production", () => {
    expect(() =>
      loadEnv({ ...base, NODE_ENV: "production", AUTH_DISABLED: "true" } as NodeJS.ProcessEnv),
    ).toThrow(/production/);
  });

  it("lit « false » comme FAUX (et pas comme vrai)", () => {
    const env = loadEnv({ ...base, AUTH_DISABLED: "false", OTEL_ENABLED: "0" } as NodeJS.ProcessEnv);
    expect(env.AUTH_DISABLED).toBe(false);
    expect(env.OTEL_ENABLED).toBe(false);
  });

  it("accepte les écritures usuelles d'un booléen vrai", () => {
    for (const valeur of ["true", "1", "yes", "oui", "on", "TRUE"]) {
      expect(loadEnv({ ...base, AUTH_DISABLED: valeur } as NodeJS.ProcessEnv).AUTH_DISABLED).toBe(true);
    }
  });

  it("rejette un booléen incompréhensible plutôt que de deviner", () => {
    expect(() => loadEnv({ ...base, AUTH_DISABLED: "peut-être" } as NodeJS.ProcessEnv)).toThrow(
      /booléenne/,
    );
  });

  it("borne la taille du pool PostgreSQL", () => {
    expect(() => loadEnv({ ...base, PG_POOL_MAX: "500" } as NodeJS.ProcessEnv)).toThrow();
  });
});
