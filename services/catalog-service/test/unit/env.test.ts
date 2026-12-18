import { describe, expect, it } from "vitest";
import { loadEnv, mongoUri } from "../../src/config/env.js";

const base = {
  MONGO_SVC_CATALOG_PASSWORD: "mongo-secret",
  PG_SVC_CATALOG_PASSWORD: "pg-secret",
  JWKS_URL: "http://auth-service:3000/.well-known/jwks.json",
};

describe("loadEnv()", () => {
  it("applique les valeurs par défaut du catalogue", () => {
    const env = loadEnv({ ...base } as NodeJS.ProcessEnv);
    expect(env.SERVICE_NAME).toBe("catalog-service");
    expect(env.MONGO_DB).toBe("catalog");
    expect(env.GRAPHQL_PATH).toBe("/graphql");
    expect(env.GRAPHQL_MAX_DEPTH).toBe(8);
  });

  it("refuse de démarrer sans mot de passe MongoDB", () => {
    const sansMongo = { ...base } as Record<string, string>;
    delete sansMongo.MONGO_SVC_CATALOG_PASSWORD;
    expect(() => loadEnv(sansMongo as NodeJS.ProcessEnv)).toThrow(/MONGO_SVC_CATALOG_PASSWORD/);
  });

  it("refuse de démarrer sans mot de passe PostgreSQL (journal des refus)", () => {
    const sansPg = { ...base } as Record<string, string>;
    delete sansPg.PG_SVC_CATALOG_PASSWORD;
    expect(() => loadEnv(sansPg as NodeJS.ProcessEnv)).toThrow(/PG_SVC_CATALOG_PASSWORD/);
  });

  it("exige un moyen de vérifier les jetons", () => {
    const sansJwks = { ...base } as Record<string, string>;
    delete sansJwks.JWKS_URL;
    expect(() => loadEnv(sansJwks as NodeJS.ProcessEnv)).toThrow(/JWKS_URL/);
  });

  it("lit « false » comme FAUX", () => {
    expect(loadEnv({ ...base, AUTH_DISABLED: "false" } as NodeJS.ProcessEnv).AUTH_DISABLED).toBe(false);
  });

  it("interdit AUTH_DISABLED et l'introspection en production", () => {
    expect(() =>
      loadEnv({ ...base, NODE_ENV: "production", AUTH_DISABLED: "true" } as NodeJS.ProcessEnv),
    ).toThrow(/production/);
    expect(() =>
      loadEnv({ ...base, NODE_ENV: "production", EXPOSE_DOCS: "true" } as NodeJS.ProcessEnv),
    ).toThrow(/introspection/);
  });

  it("construit une URI MongoDB authentifiée, échappée", () => {
    const env = loadEnv({ ...base, MONGO_SVC_CATALOG_PASSWORD: "p@ss/mot" } as NodeJS.ProcessEnv);
    const uri = mongoUri(env);
    expect(uri).toBe("mongodb://svc_catalog:p%40ss%2Fmot@mongodb:27017/catalog?authSource=catalog");
    expect(uri).not.toContain("p@ss/mot");
  });
});
