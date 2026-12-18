// Lien avec les autres API : création d'un produit = produit + ligne de stock
// (le catalogue appelle stock-service avec son jeton technique), et suppression
// refusée si le Stock a un historique. Le Stock est remplacé par un double
// conforme à son contrat pour pouvoir provoquer les refus.
import type { FastifyInstance } from "fastify";
import type { MongoClient } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, cleanupTestProducts, gql, mongoTestClient, testProductId } from "./setup.js";
import { startStockDouble, type StockDouble } from "./stockDouble.js";

let app: FastifyInstance;
let mongo: MongoClient;
let stock: StockDouble;

beforeAll(async () => {
  stock = await startStockDouble();
  process.env.STOCK_SERVICE_URL = stock.url;
  process.env.AUTH_SERVICE_URL = stock.url;
  process.env.SVC_CLIENT_SECRET = "secret-de-test";

  app = await buildTestApp();
  mongo = mongoTestClient();
  await mongo.connect();
  await cleanupTestProducts(mongo);
});

beforeEach(async () => {
  stock.mode = "ok";
  stock.calls.length = 0;
  const { resetStockClient } = await import("../../src/clients/stockClient.js");
  const { resetAuthClient } = await import("../../src/clients/authClient.js");
  resetStockClient();
  resetAuthClient();
  await cleanupTestProducts(mongo);
});

afterAll(async () => {
  await cleanupTestProducts(mongo);
  await mongo.close();
  await app.close();
  await stock.close();
  const { closeMongo } = await import("../../src/config/mongo.js");
  const { closePool } = await import("../../src/config/db.js");
  await closeMongo();
  await closePool();
  delete process.env.STOCK_SERVICE_URL;
  delete process.env.AUTH_SERVICE_URL;
  delete process.env.SVC_CLIENT_SECRET;
});

const creation = (productId: number, warehouseId = 1, requestId = `req-saga-${productId}`) => ({
  input: {
    requestId,
    productId,
    sku: `TEST-SAGA-${productId}`,
    name: `Produit saga ${productId}`,
    brand: "Marktest",
    category: "Audio de test",
    priceCents: 1999,
    initialStock: { warehouseId, quantity: 500, safetyStock: 20 },
  },
});

const MUTATION_CREATE = `mutation ($input: CreateProductInput!) {
  createProduct(input: $input) { productId status }
}`;

// Lecture DIRECTE en base : les produits en attente sont invisibles via l'API,
// c'est justement ce qu'il faut pouvoir vérifier.
async function produit(productId: number) {
  return mongo
    .db(process.env.MONGO_DB ?? "catalog")
    .collection("products")
    .findOne({ product_id: productId });
}

describe("createProduct — saga avec le Stock", () => {
  it("crée le produit puis sa ligne de stock avec le jeton technique", async () => {
    const productId = testProductId(20);
    const res = await gql<{ createProduct: { productId: number } }>(app, MUTATION_CREATE, {
      variables: creation(productId),
    });

    expect(res.errors).toBeUndefined();
    expect(res.data?.createProduct.productId).toBe(productId);

    const appelStock = stock.calls.find((c) => c.path === "/v1/inventory");
    expect(appelStock?.body).toMatchObject({ productId, warehouseId: 1, quantity: 500, safetyStock: 20 });

    const enBase = await mongo
      .db(process.env.MONGO_DB ?? "catalog")
      .collection("products")
      .findOne({ product_id: productId });
    expect(enBase).not.toBeNull();
  });

  it("panne du Stock : le produit reste en attente, invisible, et le rejeu reprend la saga", async () => {
    stock.mode = "down";
    const productId = testProductId(21);

    const premier = await gql(app, MUTATION_CREATE, { variables: creation(productId) });
    expect(premier.errors?.[0]?.extensions?.code).toBe("DEPENDENCY_UNAVAILABLE");

    // Le document existe mais n'est PAS publié : rien n'a été perdu...
    const enAttente = await produit(productId);
    expect(enAttente?.creation).toMatchObject({ pending: true });

    // ...et surtout il est invisible : pas de produit commandable sans stock.
    const lecture = await gql<{ product: unknown }>(
      app,
      `query ($id: Int!) { product(productId: $id) { productId } }`,
      { variables: { id: productId } },
    );
    expect(lecture.errors).toBeUndefined();
    expect(lecture.data?.product).toBeNull();

    // Le Stock revient : le MÊME requestId reprend la saga là où elle s'est arrêtée.
    stock.mode = "ok";
    const rejeu = await gql<{ createProduct: { productId: number } }>(app, MUTATION_CREATE, {
      variables: creation(productId),
    });
    expect(rejeu.errors).toBeUndefined();
    expect(rejeu.data?.createProduct.productId).toBe(productId);
    expect((await produit(productId))?.creation).toMatchObject({ pending: false });

    const visible = await gql<{ product: { productId: number } | null }>(
      app,
      `query ($id: Int!) { product(productId: $id) { productId } }`,
      { variables: { id: productId } },
    );
    expect(visible.data?.product?.productId).toBe(productId);
  });

  it("refus définitif du Stock (entrepôt inconnu) : le produit en attente est supprimé", async () => {
    stock.mode = "unknown-warehouse";
    const productId = testProductId(26);

    const res = await gql(app, MUTATION_CREATE, { variables: creation(productId) });
    // 400 et non 503 : c'est la demande qui est fautive. Rejouer n'y changerait
    // rien, donc l'identifiant et le SKU sont libérés.
    expect(res.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect(await produit(productId)).toBeNull();
  });

  it("idempotence : rejouer avec le même requestId ne crée pas un second produit", async () => {
    const productId = testProductId(27);

    const premier = await gql<{ createProduct: { productId: number } }>(app, MUTATION_CREATE, {
      variables: creation(productId),
    });
    const second = await gql<{ createProduct: { productId: number } }>(app, MUTATION_CREATE, {
      variables: creation(productId),
    });

    expect(premier.errors).toBeUndefined();
    expect(second.errors).toBeUndefined();
    expect(second.data?.createProduct.productId).toBe(premier.data?.createProduct.productId);

    const combien = await mongo
      .db(process.env.MONGO_DB ?? "catalog")
      .collection("products")
      .countDocuments({ "creation.requestId": `req-saga-${productId}` });
    expect(combien).toBe(1);
  });

  it("refuse le même requestId avec des données différentes", async () => {
    const productId = testProductId(28);
    await gql(app, MUTATION_CREATE, { variables: creation(productId) });

    // Même clé, prix différent : accepter renverrait le premier produit en
    // laissant croire que le second a été créé.
    const { input } = creation(productId);
    const res = await gql(app, MUTATION_CREATE, {
      variables: { input: { ...input, priceCents: 4242 } },
    });
    expect(res.errors?.[0]?.extensions?.code).toBe("REQUEST_ID_REUSED");
  });

  it("refuse un requestId hors format", async () => {
    const { input } = creation(testProductId(29));
    const res = await gql(app, MUTATION_CREATE, {
      variables: { input: { ...input, requestId: "clé invalide !" } },
    });
    expect(res.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("n'appelle pas le Stock quand aucun stock initial n'est demandé", async () => {
    const productId = testProductId(22);
    const { input } = creation(productId);
    const sansStock = { ...input };
    delete (sansStock as { initialStock?: unknown }).initialStock;

    const res = await gql(app, MUTATION_CREATE, { variables: { input: sansStock } });
    expect(res.errors).toBeUndefined();
    expect(stock.calls.filter((c) => c.path === "/v1/inventory")).toHaveLength(0);
  });
});

describe("deleteProduct — c'est le Stock qui tranche", () => {
  it("supprime le produit et ses lignes de stock", async () => {
    const productId = testProductId(23);
    await gql(app, MUTATION_CREATE, { variables: creation(productId) });

    const res = await gql<{ deleteProduct: { deleted: boolean; stockLinesRemoved: boolean } }>(
      app,
      `mutation ($id: Int!) { deleteProduct(productId: $id) { deleted stockLinesRemoved } }`,
      { variables: { id: productId } },
    );
    expect(res.errors).toBeUndefined();
    expect(res.data?.deleteProduct).toEqual({ deleted: true, stockLinesRemoved: true });
  });

  it("refuse la suppression d'un produit déjà commandé et renvoie vers l'archivage", async () => {
    const productId = testProductId(24);
    await gql(app, MUTATION_CREATE, { variables: creation(productId) });
    stock.mode = "has-history";

    const res = await gql(
      app,
      `mutation ($id: Int!) { deleteProduct(productId: $id) { deleted } }`,
      { variables: { id: productId } },
    );
    expect(res.errors?.[0]?.extensions?.code).toBe("PRODUCT_HAS_HISTORY");
    expect(res.errors?.[0]?.message).toMatch(/archiv/i);

    // Le produit est toujours là : rien n'a été supprimé.
    const enBase = await mongo
      .db(process.env.MONGO_DB ?? "catalog")
      .collection("products")
      .findOne({ product_id: productId });
    expect(enBase).not.toBeNull();
  });

  it("supprime le produit même sans ligne de stock (404 du Stock)", async () => {
    const productId = testProductId(25);
    const { input } = creation(productId);
    const sansStock = { ...input };
    delete (sansStock as { initialStock?: unknown }).initialStock;
    await gql(app, MUTATION_CREATE, { variables: { input: sansStock } });
    stock.mode = "no-line";

    const res = await gql<{ deleteProduct: { deleted: boolean; stockLinesRemoved: boolean } }>(
      app,
      `mutation ($id: Int!) { deleteProduct(productId: $id) { deleted stockLinesRemoved } }`,
      { variables: { id: productId } },
    );
    expect(res.errors).toBeUndefined();
    expect(res.data?.deleteProduct).toEqual({ deleted: true, stockLinesRemoved: false });
  });
});
