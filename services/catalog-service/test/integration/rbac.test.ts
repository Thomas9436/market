// Contrôle de rôle PAR REQUÊTE ET PAR MUTATION (exigence du sujet) : les droits
// viennent de la directive @requireRoles du contrat, et chaque refus doit finir
// dans ops.app_logs.
import type { FastifyInstance } from "fastify";
import { exportSPKI, generateKeyPair, SignJWT } from "jose";
import type { MongoClient } from "mongodb";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, cleanupTestProducts, configureTestEnv, gql, mongoTestClient } from "./setup.js";

const ISSUER = "market-auth";
const AUDIENCE = "market";

let app: FastifyInstance;
let mongo: MongoClient;
let pg: Pool;
let signer: (roles: string[], options?: { expired?: boolean; issuer?: string }) => Promise<string>;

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

  signer = async (roles, options = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ roles })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject("tests@market.test")
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(options.expired ? now - 3600 : now)
      .setExpirationTime(options.expired ? now - 1800 : now + 300)
      .sign(privateKey);
  };

  const { buildApp } = await import("../../src/app.js");
  app = await buildApp();
  await app.ready();

  mongo = mongoTestClient();
  await mongo.connect();
  pg = adminPool();
});

afterAll(async () => {
  await cleanupTestProducts(mongo);
  await mongo.close();
  await pg.end();
  await app.close();
  const { closeMongo } = await import("../../src/config/mongo.js");
  const { closePool } = await import("../../src/config/db.js");
  await closeMongo();
  await closePool();
  delete process.env.JWT_PUBLIC_KEY;
  delete process.env.AUTH_DISABLED;
});

const LECTURE = `{ searchProducts(limit: 1) { total } }`;
const MUTATION = `mutation { createProduct(input: {
    requestId: "req-rbac-1",
    sku: "TEST-RBAC-1", name: "Interdit", brand: "Marktest",
    category: "Audio de test", priceCents: 100 }) { productId } }`;

describe("401 — authentification", () => {
  it("refuse une lecture sans jeton", async () => {
    const res = await gql(app, LECTURE);
    expect(res.status).toBe(401);
    expect(res.errors?.[0]?.extensions?.code).toBe("UNAUTHENTICATED");
  });

  it("refuse un jeton expiré", async () => {
    const res = await gql(app, LECTURE, { token: await signer(["admin"], { expired: true }) });
    expect(res.status).toBe(401);
  });

  it("refuse un jeton signé par un autre émetteur", async () => {
    const res = await gql(app, LECTURE, { token: await signer(["admin"], { issuer: "pirate" }) });
    expect(res.status).toBe(401);
  });

  it("laisse passer la sonde health, qui est publique", async () => {
    const res = await gql<{ health: { status: string } }>(app, `{ health { status service } }`);
    expect(res.status).toBe(200);
    expect(res.errors).toBeUndefined();
    expect(res.data?.health.status).toBe("ok");
  });
});

describe("403 — autorisation par champ", () => {
  it("un analyst lit le catalogue", async () => {
    const res = await gql(app, LECTURE, { token: await signer(["analyst"]) });
    expect(res.status).toBe(200);
    expect(res.errors).toBeUndefined();
  });

  it("un analyst ne crée pas de produit", async () => {
    const res = await gql(app, MUTATION, { token: await signer(["analyst"]) });
    expect(res.status).toBe(403);
    expect(res.errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect(res.errors?.[0]?.extensions?.requiredRoles).toEqual(["admin", "catalog_manager"]);
  });

  it("un logistics ne crée pas de produit", async () => {
    const res = await gql(app, MUTATION, { token: await signer(["logistics"]) });
    expect(res.status).toBe(403);
  });

  it("un catalog_manager crée un produit mais ne le supprime pas", async () => {
    const creation = await gql<{ createProduct: { productId: number } }>(app, MUTATION, {
      token: await signer(["catalog_manager"]),
    });
    expect(creation.errors).toBeUndefined();
    const productId = creation.data!.createProduct.productId;

    const suppression = await gql(
      app,
      `mutation ($id: Int!) { deleteProduct(productId: $id) { deleted } }`,
      { variables: { id: productId }, token: await signer(["catalog_manager"]) },
    );
    expect(suppression.status).toBe(403);
    expect(suppression.errors?.[0]?.extensions?.requiredRoles).toEqual(["admin"]);
  });

  it("service_account lit le catalogue (saga) mais n'écrit pas", async () => {
    const lecture = await gql(app, LECTURE, { token: await signer(["service_account"]) });
    expect(lecture.status).toBe(200);

    const ecriture = await gql(app, MUTATION, { token: await signer(["service_account"]) });
    expect(ecriture.status).toBe(403);
  });

  it("service_account ne voit pas la répartition par catégorie (réservée au dashboard)", async () => {
    const res = await gql(app, `{ categories { category } }`, {
      token: await signer(["service_account"]),
    });
    expect(res.status).toBe(403);
  });

  it("le champ refusé est nommé dans l'erreur, par mutation", async () => {
    const res = await gql(app, MUTATION, { token: await signer(["analyst"]) });
    expect(res.errors?.[0]?.extensions?.field).toBe("createProduct");
  });
});

describe("traçabilité", () => {
  it("écrit chaque refus 401/403 dans ops.app_logs", async () => {
    const avant = await compteRefus(pg);
    await gql(app, LECTURE);
    await gql(app, MUTATION, { token: await signer(["analyst"]) });
    // L'écriture du journal est attendue par le plugin Apollo avant la réponse.
    const apres = await compteRefus(pg);
    expect(apres).toBeGreaterThanOrEqual(avant + 2);
  });
});

async function compteRefus(pool: Pool): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM ops.app_logs
      WHERE service = 'catalog-service' AND event IN ('auth.unauthorized', 'auth.forbidden')`,
  );
  return Number(rows[0]?.n ?? 0);
}
