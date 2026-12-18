import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

const base = {
  PG_SVC_PAYMENTS_PASSWORD: "secret",
  JWKS_URL: "http://auth:3000/.well-known/jwks.json",
};

describe("loadEnv()", () => {
  it("applique les valeurs par défaut, dont la limite de refus", () => {
    const env = loadEnv({ ...base } as NodeJS.ProcessEnv);
    expect(env.SERVICE_NAME).toBe("payment-service");
    expect(env.PAYMENT_MAX_AMOUNT_CENTS).toBe(20_000);
    expect(env.PAYMENT_FAILURE_RATE).toBe(0);
  });

  it("refuse de démarrer sans mot de passe de base", () => {
    expect(() => loadEnv({ JWKS_URL: base.JWKS_URL } as NodeJS.ProcessEnv)).toThrow(
      /PG_SVC_PAYMENTS_PASSWORD/,
    );
  });

  it("lit « false » comme FAUX", () => {
    expect(loadEnv({ ...base, AUTH_DISABLED: "false" } as NodeJS.ProcessEnv).AUTH_DISABLED).toBe(false);
  });

  it("interdit AUTH_DISABLED en production", () => {
    expect(() =>
      loadEnv({ ...base, NODE_ENV: "production", AUTH_DISABLED: "true" } as NodeJS.ProcessEnv),
    ).toThrow(/production/);
  });

  it("interdit la simulation de panne en production", () => {
    expect(() =>
      loadEnv({ ...base, NODE_ENV: "production", PAYMENT_FAILURE_RATE: "0.5" } as NodeJS.ProcessEnv),
    ).toThrow(/production/);
  });

  it("borne le taux d'échec simulé à 1", () => {
    expect(() => loadEnv({ ...base, PAYMENT_FAILURE_RATE: "2" } as NodeJS.ProcessEnv)).toThrow();
  });
});
