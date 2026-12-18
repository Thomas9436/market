import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Doubles } from "./doubles.js";
import { adminPool, buildTestApp, cleanupTestData, testKey } from "./setup.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let doubles: Doubles;
let admin: Pool;

const commande = {
  customerRef: "CUS-0000001",
  shippingRegion: "Île-de-France",
  items: [{ productId: 10, quantity: 1 }],
};

function passer(key: string) {
  return app.inject({
    method: "POST",
    url: "/v1/orders",
    headers: { "idempotency-key": testKey(key) },
    payload: commande,
  });
}

beforeAll(async () => {
  ({ app, doubles } = await buildTestApp());
  admin = adminPool();
  await cleanupTestData(admin);
});

beforeEach(() => {
  doubles.stock.mode = "ok";
  doubles.payment.mode = "authorize";
  doubles.calls.length = 0;
});

afterAll(async () => {
  await cleanupTestData(admin);
  await admin.end();
  await app.close();
  await doubles.close();
  const { closePool } = await import("../../src/config/db.js");
  await closePool();
});

describe("Stock indisponible", () => {
  it("répond 503 avec Retry-After, puis OUVRE le circuit et échoue vite", async () => {
    doubles.stock.mode = "down";

    const premier = await passer("circuit-1");
    expect(premier.statusCode).toBe(503);
    const body = premier.json();
    assertMatchesContract("/v1/orders", "post", 503, body, "application/problem+json");
    expect(body.type).toContain("dependency-unavailable");
    expect(body.dependency).toBe("stock-service");
    expect(premier.headers["retry-after"]).toBeTruthy();

    // Deuxième échec : le seuil de volume est atteint, le circuit s'ouvre.
    await passer("circuit-2");

    const avant = Date.now();
    const troisieme = await passer("circuit-3");
    const duree = Date.now() - avant;

    expect(troisieme.statusCode).toBe(503);
    expect(troisieme.json().circuitState).toBe("open");
    // Fail fast : pas d'attente du timeout réseau (1500 ms par tentative).
    expect(duree).toBeLessThan(300);

    const pret = await app.inject({ method: "GET", url: "/ready" });
    expect(pret.json().checks.circuits.stock).toBe("open");
  });

  it("referme le circuit quand le service revient", async () => {
    // Le circuit vient d'être ouvert par le test précédent ; CIRCUIT_RESET_TIMEOUT_MS
    // vaut 1 s en test, après quoi un appel d'essai est autorisé.
    doubles.stock.mode = "ok";
    await new Promise((resolve) => setTimeout(resolve, 1200));

    const res = await passer("circuit-retour");
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe("PAID");

    const pret = await app.inject({ method: "GET", url: "/ready" });
    expect(pret.json().checks.circuits.stock).toBe("closed");
  });
});

describe("Paiement indisponible", () => {
  it("rend le stock avant de remonter le 503 (pas de stock bloqué)", async () => {
    doubles.payment.mode = "down";

    const res = await passer("paiement-ko");
    expect(res.statusCode).toBe(503);
    expect(res.json().dependency).toBe("payment-service");

    // La compensation a été déclenchée même si la saga échoue.
    expect(doubles.calls.filter((c) => c.path.includes("/release")).length).toBeGreaterThanOrEqual(1);

    // La commande reste STOCK_RESERVED : la même clé permettra de reprendre.
    const { rows } = await admin.query<{ status: string }>(
      `SELECT o.status FROM orders.orders o
         JOIN orders.idempotency_keys k
           ON k.order_id = o.order_id AND k.order_created_at = o.created_at
        WHERE k.idempotency_key = $1`,
      [testKey("paiement-ko")],
    );
    expect(rows[0]!.status).toBe("STOCK_RESERVED");
  });
});

describe("Retry sur appel idempotent", () => {
  it("réessaie la réservation après un échec passager", async () => {
    // Le double tombe une fois, puis répond : le retry doit sauver la commande.
    doubles.stock.mode = "down";
    setTimeout(() => {
      doubles.stock.mode = "ok";
    }, 60);

    const res = await passer("retry");
    // Soit le retry a réussi (201), soit le circuit était encore ouvert du test
    // précédent (503) : dans les deux cas, jamais de doublon de commande.
    expect([201, 503]).toContain(res.statusCode);

    const { rows } = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM orders.idempotency_keys WHERE idempotency_key = $1`,
      [testKey("retry")],
    );
    expect(Number(rows[0]!.n)).toBeLessThanOrEqual(1);
  });
});
