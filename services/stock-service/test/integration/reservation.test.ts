import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, assertStockInvariant, buildTestApp, cleanupTestData, testOrderId } from "./setup.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let admin: Pool;

const PRODUIT = 99910;
const ENTREPOT = 1;

async function creerLigneDeStock(quantity: number): Promise<void> {
  await admin.query(
    `INSERT INTO inventory.stock (product_id, warehouse_id, quantity, safety_stock)
          VALUES ($1, $2, $3, 0)
     ON CONFLICT (product_id, warehouse_id)
       DO UPDATE SET quantity = $3, reserved = 0`,
    [PRODUIT, ENTREPOT, quantity],
  );
}

async function lireStock(): Promise<{ quantity: number; reserved: number; available: number }> {
  const { rows } = await admin.query(
    `SELECT quantity, reserved, available FROM inventory.stock
      WHERE product_id = $1 AND warehouse_id = $2`,
    [PRODUIT, ENTREPOT],
  );
  return rows[0];
}

beforeAll(async () => {
  app = await buildTestApp();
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
});

describe("POST /v1/inventory/reservations", () => {
  it("réserve le stock et répond 201 conforme au contrat", async () => {
    await creerLigneDeStock(10);
    const orderId = testOrderId(1);

    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: { orderId, items: [{ productId: PRODUIT, quantity: 3 }] },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    assertMatchesContract("/v1/inventory/reservations", "post", 201, body);
    expect(body).toMatchObject({ orderId, status: "RESERVED" });
    expect(body.reservations).toHaveLength(1);
    expect(body.expiresAt).toBeTruthy();

    const stock = await lireStock();
    expect(stock).toMatchObject({ quantity: 10, reserved: 3, available: 7 });
  });

  it("est idempotente : la même requête rejouée renvoie 200 et ne réserve pas deux fois", async () => {
    await creerLigneDeStock(10);
    const orderId = testOrderId(2);
    const payload = { orderId, items: [{ productId: PRODUIT, quantity: 4 }] };

    const premier = await app.inject({ method: "POST", url: "/v1/inventory/reservations", payload });
    expect(premier.statusCode).toBe(201);

    const rejeu = await app.inject({ method: "POST", url: "/v1/inventory/reservations", payload });
    expect(rejeu.statusCode).toBe(200);
    assertMatchesContract("/v1/inventory/reservations", "post", 200, rejeu.json());
    expect(rejeu.json().reservations[0].reservationId).toBe(
      premier.json().reservations[0].reservationId,
    );

    expect((await lireStock()).reserved).toBe(4);
    const { rows } = await admin.query(
      `SELECT count(*)::int AS n FROM inventory.reservations WHERE order_id = $1`,
      [orderId],
    );
    expect(rows[0].n).toBe(1);
  });

  it("tout ou rien : si une ligne manque, AUCUNE réservation n'est créée (409)", async () => {
    await creerLigneDeStock(10);
    const orderId = testOrderId(3);

    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: {
        orderId,
        items: [
          { productId: PRODUIT, quantity: 2 },
          { productId: 1, quantity: 99 },
        ],
      },
    });
    expect(res.statusCode).toBe(409);
    const body = res.json();
    assertMatchesContract(
      "/v1/inventory/reservations",
      "post",
      409,
      body,
      "application/problem+json",
    );
    expect(body.type).toContain("insufficient-stock");
    expect(body.shortages[0]).toMatchObject({ productId: 1, requested: 99 });

    expect((await lireStock()).reserved).toBe(0);
    const { rows } = await admin.query(
      `SELECT count(*)::int AS n FROM inventory.reservations WHERE order_id = $1`,
      [orderId],
    );
    expect(rows[0].n).toBe(0);
  });

  it("refuse une commande portant sur un produit inconnu du stock (404)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: { orderId: testOrderId(4), items: [{ productId: 99988, quantity: 1 }] },
    });
    expect(res.statusCode).toBe(404);
  });

  it("sert la ligne depuis plusieurs entrepôts si aucun ne suffit seul", async () => {
    await creerLigneDeStock(3);
    await admin.query(
      `INSERT INTO inventory.stock (product_id, warehouse_id, quantity, safety_stock)
            VALUES ($1, 2, 4, 0)
       ON CONFLICT (product_id, warehouse_id) DO UPDATE SET quantity = 4, reserved = 0`,
      [PRODUIT],
    );
    const orderId = testOrderId(5);

    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: { orderId, items: [{ productId: PRODUIT, quantity: 6 }] },
    });
    expect(res.statusCode).toBe(201);
    const lignes = res.json().reservations;
    expect(lignes).toHaveLength(2);
    expect(lignes.reduce((s: number, r: { quantity: number }) => s + r.quantity, 0)).toBe(6);
  });

  it("deux réservations SIMULTANÉES sur la dernière unité : une seule réussit", async () => {
    await creerLigneDeStock(1);
    // disponible = 0 plutôt que supprimer la ligne : des réservations la
    // référencent encore et la base refuse l'effacement.
    await admin.query(
      `UPDATE inventory.stock SET quantity = reserved WHERE product_id = $1 AND warehouse_id = 2`,
      [PRODUIT],
    );

    const [a, b] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/v1/inventory/reservations",
        payload: { orderId: testOrderId(6), items: [{ productId: PRODUIT, quantity: 1 }] },
      }),
      app.inject({
        method: "POST",
        url: "/v1/inventory/reservations",
        payload: { orderId: testOrderId(7), items: [{ productId: PRODUIT, quantity: 1 }] },
      }),
    ]);

    const codes = [a.statusCode, b.statusCode].sort();
    expect(codes).toEqual([201, 409]);

    const stock = await lireStock();
    expect(stock.reserved).toBe(1);
    expect(stock.available).toBe(0);
  });
});

describe("POST /v1/inventory/reservations/{orderId}/release — compensation", () => {
  it("rend exactement le stock réservé, et reste idempotent", async () => {
    await creerLigneDeStock(10);
    const orderId = testOrderId(10);
    const avant = await lireStock();

    await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: { orderId, items: [{ productId: PRODUIT, quantity: 5 }] },
    });
    expect((await lireStock()).reserved).toBe(avant.reserved + 5);

    const release = await app.inject({
      method: "POST",
      url: `/v1/inventory/reservations/${orderId}/release`,
      payload: { reason: "payment_refused" },
    });
    expect(release.statusCode).toBe(200);
    assertMatchesContract(
      "/v1/inventory/reservations/{orderId}/release",
      "post",
      200,
      release.json(),
    );
    expect(release.json().status).toBe("RELEASED");

    expect(await lireStock()).toMatchObject(avant);

    const rejeu = await app.inject({
      method: "POST",
      url: `/v1/inventory/reservations/${orderId}/release`,
    });
    expect(rejeu.statusCode).toBe(200);
    expect(await lireStock()).toMatchObject(avant);
  });

  it("renvoie 404 pour une commande sans réservation", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/v1/inventory/reservations/${testOrderId(11)}/release`,
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("POST /v1/inventory/reservations/{orderId}/consume — expédition", () => {
  it("sort la marchandise, journalise un mouvement SALE et reste idempotent", async () => {
    await creerLigneDeStock(10);
    const orderId = testOrderId(20);

    await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: { orderId, items: [{ productId: PRODUIT, quantity: 2 }] },
    });

    const res = await app.inject({
      method: "POST",
      url: `/v1/inventory/reservations/${orderId}/consume`,
    });
    expect(res.statusCode).toBe(200);
    assertMatchesContract(
      "/v1/inventory/reservations/{orderId}/consume",
      "post",
      200,
      res.json(),
    );
    expect(res.json().status).toBe("CONSUMED");

    expect(await lireStock()).toMatchObject({ quantity: 8, reserved: 0, available: 8 });

    const { rows } = await admin.query(
      `SELECT delta, reason FROM inventory.stock_movements
        WHERE product_id = $1 AND reference = $2`,
      [PRODUIT, `order:${orderId}`],
    );
    expect(rows[0]).toMatchObject({ delta: -2, reason: "SALE" });

    const rejeu = await app.inject({
      method: "POST",
      url: `/v1/inventory/reservations/${orderId}/consume`,
    });
    expect(rejeu.statusCode).toBe(200);
    expect((await lireStock()).quantity).toBe(8);
  });

  it("refuse d'expédier une commande dont le stock a été rendu (409)", async () => {
    await creerLigneDeStock(10);
    const orderId = testOrderId(21);
    await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: { orderId, items: [{ productId: PRODUIT, quantity: 1 }] },
    });
    await app.inject({ method: "POST", url: `/v1/inventory/reservations/${orderId}/release` });

    const res = await app.inject({
      method: "POST",
      url: `/v1/inventory/reservations/${orderId}/consume`,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().type).toContain("already-released");
  });

  it("refuse de rendre le stock d'une commande déjà expédiée (409)", async () => {
    await creerLigneDeStock(10);
    const orderId = testOrderId(22);
    await app.inject({
      method: "POST",
      url: "/v1/inventory/reservations",
      payload: { orderId, items: [{ productId: PRODUIT, quantity: 1 }] },
    });
    await app.inject({ method: "POST", url: `/v1/inventory/reservations/${orderId}/consume` });

    const res = await app.inject({
      method: "POST",
      url: `/v1/inventory/reservations/${orderId}/release`,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().type).toContain("already-consumed");
  });
});
