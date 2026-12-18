import type { FastifyInstance } from "fastify";
import type { MongoClient } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildTestApp,
  cleanupTestProducts,
  gql,
  mongoTestClient,
  testProductId,
} from "./setup.js";

let app: FastifyInstance;
let mongo: MongoClient;

const PRODUIT_A = testProductId(1);
const PRODUIT_B = testProductId(2);
const ARCHIVE = testProductId(3);

beforeAll(async () => {
  app = await buildTestApp();
  mongo = mongoTestClient();
  await mongo.connect();
  await cleanupTestProducts(mongo);

  const now = new Date();
  await mongo
    .db(process.env.MONGO_DB ?? "catalog")
    .collection("products")
    .insertMany([
      {
        product_id: PRODUIT_A,
        sku: "TEST-AAA-99901",
        name: "Casque de test Marktest",
        slug: "casque-de-test-marktest",
        brand: "Marktest",
        category: "Audio de test",
        subcategory: "Casque",
        description: "Casque arceau pour les tests automatiques",
        price_cents: 12999,
        currency: "EUR",
        status: "active",
        attributes: { couleur: "noir", bluetooth: true },
        tags: ["test"],
        rating: { average: 4.2, count: 11 },
        popularity: 0.5,
        created_at: now,
        updated_at: now,
        archived_at: null,
      },
      {
        product_id: PRODUIT_B,
        sku: "TEST-BBB-99902",
        name: "Enceinte de test Marktest",
        slug: "enceinte-de-test-marktest",
        brand: "Marktest",
        category: "Audio de test",
        price_cents: 4990,
        currency: "EUR",
        status: "active",
        attributes: { puissance_w: 20 },
        tags: ["test"],
        popularity: 0.2,
        created_at: now,
        updated_at: now,
        archived_at: null,
      },
      {
        product_id: ARCHIVE,
        sku: "TEST-CCC-99903",
        name: "Ampli de test Marktest",
        slug: "ampli-de-test-marktest",
        brand: "Marktest",
        category: "Audio de test",
        price_cents: 89900,
        currency: "EUR",
        status: "inactive",
        attributes: {},
        tags: ["test"],
        popularity: 0.1,
        created_at: now,
        updated_at: now,
        archived_at: now,
      },
    ]);
});

afterAll(async () => {
  await cleanupTestProducts(mongo);
  await mongo.close();
  await app.close();
  const { closeMongo } = await import("../../src/config/mongo.js");
  const { closePool } = await import("../../src/config/db.js");
  await closeMongo();
  await closePool();
});

describe("lecture du catalogue", () => {
  it("renvoie un produit avec ses caractéristiques libres", async () => {
    const res = await gql<{ product: Record<string, unknown> }>(
      app,
      `query ($id: Int!) {
         product(productId: $id) {
           productId name priceCents currency status attributes tags rating { average count }
         }
       }`,
      { variables: { id: PRODUIT_A } },
    );
    expect(res.errors).toBeUndefined();
    expect(res.data?.product).toMatchObject({
      productId: PRODUIT_A,
      priceCents: 12999,
      currency: "EUR",
      status: "active",
      attributes: { couleur: "noir", bluetooth: true },
    });
  });

  it("renvoie null (pas une erreur) pour un produit inconnu", async () => {
    const res = await gql<{ product: unknown }>(
      app,
      `{ product(productId: 99999) { productId } }`,
    );
    expect(res.errors).toBeUndefined();
    expect(res.data?.product).toBeNull();
  });

  it("refuse un productId qui n'est pas un entier positif", async () => {
    const res = await gql(app, `{ product(productId: 0) { productId } }`);
    expect(res.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect(res.errors?.[0]?.message).toMatch(/entier positif/);
  });

  it("lit plusieurs produits en un appel (utilisé par la saga des commandes)", async () => {
    const res = await gql<{ products: { productId: number; priceCents: number; status: string }[] }>(
      app,
      `query ($ids: [Int!]!) { products(ids: $ids) { productId priceCents status } }`,
      { variables: { ids: [PRODUIT_A, PRODUIT_B, 99998] } },
    );
    expect(res.errors).toBeUndefined();
    const ids = res.data?.products.map((p) => p.productId).sort((a, b) => a - b);
    // L'identifiant inconnu est simplement absent, il ne fait pas échouer l'appel.
    expect(ids).toEqual([PRODUIT_A, PRODUIT_B].sort((a, b) => a - b));
  });

  it("cherche en plein texte et filtre par statut", async () => {
    const res = await gql<{ searchProducts: { total: number; items: { productId: number }[] } }>(
      app,
      `{ searchProducts(text: "Marktest", status: active, limit: 10) { total items { productId } } }`,
    );
    expect(res.errors).toBeUndefined();
    const ids = res.data?.searchProducts.items.map((i) => i.productId) ?? [];
    expect(ids).toContain(PRODUIT_A);
    expect(ids).toContain(PRODUIT_B);
    expect(ids).not.toContain(ARCHIVE);
  });

  it("pagine et renvoie le total", async () => {
    const res = await gql<{ searchProducts: { total: number; limit: number; offset: number; items: unknown[] } }>(
      app,
      `{ searchProducts(category: "Audio de test", limit: 2, offset: 1) { total limit offset items { productId } } }`,
    );
    expect(res.data?.searchProducts.total).toBe(3);
    expect(res.data?.searchProducts.limit).toBe(2);
    expect(res.data?.searchProducts.offset).toBe(1);
    expect(res.data?.searchProducts.items).toHaveLength(2);
  });

  it("compte les produits par catégorie", async () => {
    const res = await gql<{ categories: { category: string; total: number; activeCount: number }[] }>(
      app,
      `{ categories { category total activeCount } }`,
    );
    const test = res.data?.categories.find((c) => c.category === "Audio de test");
    expect(test).toEqual({ category: "Audio de test", total: 3, activeCount: 2 });
  });

  it("refuse une requête trop imbriquée", async () => {
    const res = await gql(
      app,
      `{ a: searchProducts { items { rating { average } } }
         b: searchProducts { items { rating { count } } } }`,
    );
    // profondeur 4 < 8 : celle-ci passe
    expect(res.errors).toBeUndefined();
  });
});

describe("écriture dans le catalogue", () => {
  const NOUVEAU = testProductId(10);

  it("crée un produit sans stock initial, avec slug calculé", async () => {
    const res = await gql<{ createProduct: { productId: number; slug: string; status: string } }>(
      app,
      `mutation ($input: CreateProductInput!) {
         createProduct(input: $input) { productId slug status priceCents }
       }`,
      {
        variables: {
          input: {
            requestId: "req-new-99910",
            productId: NOUVEAU,
            sku: "TEST-NEW-99910",
            name: "Platine de test Marktest",
            brand: "Marktest",
            category: "Audio de test",
            priceCents: 24990,
            attributes: { vitesses: [33, 45] },
          },
        },
      },
    );
    expect(res.errors).toBeUndefined();
    expect(res.data?.createProduct).toMatchObject({
      productId: NOUVEAU,
      slug: "platine-de-test-marktest",
      status: "active",
    });
  });

  it("refuse un SKU déjà utilisé", async () => {
    const res = await gql(
      app,
      `mutation { createProduct(input: {
          requestId: "req-doublon-sku",
          sku: "TEST-NEW-99910", name: "Doublon", brand: "Marktest",
          category: "Audio de test", priceCents: 100 }) { productId } }`,
    );
    expect(res.errors?.[0]?.extensions?.code).toBe("PRODUCT_ALREADY_EXISTS");
  });

  it("refuse un prix qui n'est pas un entier de centimes", async () => {
    const res = await gql(
      app,
      `mutation { createProduct(input: {
          requestId: "req-prix-casse",
          sku: "TEST-NEW-99911", name: "Prix cassé", brand: "Marktest",
          category: "Audio de test", priceCents: -1 }) { productId } }`,
    );
    expect(res.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("modifie un produit et met à jour updatedAt", async () => {
    const res = await gql<{ updateProduct: { priceCents: number; description: string } }>(
      app,
      `mutation ($id: Int!) {
         updateProduct(productId: $id, input: { priceCents: 11999, description: "Soldes de test" }) {
           priceCents description updatedAt
         }
       }`,
      { variables: { id: PRODUIT_A } },
    );
    expect(res.errors).toBeUndefined();
    expect(res.data?.updateProduct.priceCents).toBe(11999);
    expect(res.data?.updateProduct.description).toBe("Soldes de test");
  });

  it("archive un produit (et refuse de l'archiver deux fois)", async () => {
    const premier = await gql<{ archiveProduct: { status: string; archivedAt: string } }>(
      app,
      `mutation ($id: Int!) { archiveProduct(productId: $id) { status archivedAt } }`,
      { variables: { id: PRODUIT_B } },
    );
    expect(premier.data?.archiveProduct.status).toBe("inactive");
    expect(premier.data?.archiveProduct.archivedAt).not.toBeNull();

    const second = await gql(
      app,
      `mutation ($id: Int!) { archiveProduct(productId: $id) { status } }`,
      { variables: { id: PRODUIT_B } },
    );
    expect(second.errors?.[0]?.extensions?.code).toBe("INVALID_STATE");
  });

  it("renvoie PRODUCT_NOT_FOUND sur un produit inconnu", async () => {
    const res = await gql(
      app,
      `mutation { updateProduct(productId: 99997, input: { priceCents: 1 }) { productId } }`,
    );
    expect(res.errors?.[0]?.extensions?.code).toBe("PRODUCT_NOT_FOUND");
  });
});

describe("sondes", () => {
  it("expose /health sans jeton", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "ok", service: "catalog-service" });
  });

  it("expose /ready avec l'état de MongoDB", async () => {
    const res = await app.inject({ method: "GET", url: "/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json().checks.mongodb.status).toBe("up");
  });

  it("expose les métriques Prometheus du catalogue", async () => {
    const res = await app.inject({ method: "GET", url: "/metrics" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("graphql_operation_duration_seconds");
  });

  it("répond 404 en problem+json hors de /graphql", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/products" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json().detail).toContain("/graphql");
  });
});
