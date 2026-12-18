import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminPool, assertStockInvariant, buildTestApp, cleanupTestData } from "./setup.js";
import { assertMatchesContract } from "./validator.js";

let app: FastifyInstance;
let admin: Pool;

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

describe("GET /v1/warehouses", () => {
  it("renvoie les entrepôts avec un taux de remplissage conforme au contrat", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/warehouses" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/warehouses", "get", 200, body);
    expect(body.items.length).toBeGreaterThan(0);
    for (const w of body.items) {
      const attendu = Math.round((1000 * w.unitsInStock) / w.capacityUnits) / 10;
      expect(Math.abs(w.fillRatePct - attendu)).toBeLessThanOrEqual(0.1);
      expect(w.status).toBe(w.fillRatePct > w.alertThresholdPct ? "SATURATION_PROCHE" : "NORMAL");
    }
  });

  it("filtre les entrepôts proches de la saturation", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/warehouses?saturatedOnly=true" });
    expect(res.statusCode).toBe(200);
    for (const w of res.json().items) expect(w.status).toBe("SATURATION_PROCHE");
  });
});

describe("GET /v1/inventory/{productId}", () => {
  it("agrège le stock de tous les entrepôts", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/inventory/1" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/inventory/{productId}", "get", 200, body);
    expect(body.productId).toBe(1);
    const somme = body.warehouses.reduce((s: number, w: { quantity: number }) => s + w.quantity, 0);
    expect(body.quantity).toBe(somme);
    expect(body.available).toBe(body.quantity - body.reserved);
  });

  it("renvoie 404 problem+json pour un produit inconnu", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/inventory/99999" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    const body = res.json();
    assertMatchesContract("/v1/inventory/{productId}", "get", 404, body, "application/problem+json");
    expect(body.type).toContain("not-found");
    expect(body.traceId).toBeTruthy();
  });

  it.each(["BANANE", "PRD-00001", "0", "-1", "1.5", "2147483648"])(
    "refuse un identifiant produit invalide : %s",
    async (id) => {
      const res = await app.inject({ method: "GET", url: `/v1/inventory/${id}` });
      expect(res.statusCode).toBe(400);
      expect(res.json().type).toContain("validation-error");
    },
  );
});

describe("GET /v1/inventory/low-stock", () => {
  it("ne renvoie que des lignes réellement en tension", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/inventory/low-stock?limit=5" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/inventory/low-stock", "get", 200, body);
    expect(body.items.length).toBeLessThanOrEqual(5);
    for (const l of body.items) expect(l.available).toBeLessThanOrEqual(l.safetyStock);
  });

  it("refuse une limite hors bornes (contrat : 1..200)", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/inventory/low-stock?limit=5000" });
    expect(res.statusCode).toBe(400);
  });
});

describe("PUT /v1/inventory/{productId} — verrou optimiste", () => {
  const productId = 2;

  it("exige l'en-tête If-Match (428)", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/v1/inventory/${productId}`,
      payload: { warehouseId: 1, quantity: 42 },
    });
    expect(res.statusCode).toBe(428);
    expect(res.json().type).toContain("precondition-required");
  });

  it("refuse une version obsolète (412) sans rien modifier", async () => {
    const avant = await app.inject({ method: "GET", url: `/v1/inventory/${productId}` });
    const ligne = avant.json().warehouses[0];

    const res = await app.inject({
      method: "PUT",
      url: `/v1/inventory/${productId}`,
      headers: { "if-match": String(ligne.version + 999) },
      payload: { warehouseId: ligne.warehouseId, quantity: ligne.quantity + 5 },
    });
    expect(res.statusCode).toBe(412);
    assertMatchesContract(
      "/v1/inventory/{productId}",
      "put",
      412,
      res.json(),
      "application/problem+json",
    );

    const apres = await app.inject({ method: "GET", url: `/v1/inventory/${productId}` });
    const inchangee = apres
      .json()
      .warehouses.find((w: { warehouseId: number }) => w.warehouseId === ligne.warehouseId);
    expect(inchangee.quantity).toBe(ligne.quantity);
    expect(inchangee.version).toBe(ligne.version);
  });

  it("ajuste la quantité, incrémente la version et journalise un mouvement", async () => {
    const avant = await app.inject({ method: "GET", url: `/v1/inventory/${productId}` });
    const ligne = avant.json().warehouses[0];
    const nouvelle = ligne.quantity + 7;

    const res = await app.inject({
      method: "PUT",
      url: `/v1/inventory/${productId}`,
      headers: { "if-match": String(ligne.version) },
      payload: {
        warehouseId: ligne.warehouseId,
        quantity: nouvelle,
        reason: "RESTOCK",
        reference: "test:integration",
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    assertMatchesContract("/v1/inventory/{productId}", "put", 200, body);
    expect(body.quantity).toBe(nouvelle);
    expect(body.version).toBe(ligne.version + 1);
    expect(res.headers.etag).toBe(String(ligne.version + 1));

    const mouvements = await admin.query(
      `SELECT delta, reason FROM inventory.stock_movements
        WHERE reference = 'test:integration' AND product_id = $1`,
      [productId],
    );
    expect(mouvements.rows.at(-1)).toMatchObject({ delta: 7, reason: "RESTOCK" });

    const retour = await app.inject({
      method: "PUT",
      url: `/v1/inventory/${productId}`,
      headers: { "if-match": String(body.version) },
      payload: { warehouseId: ligne.warehouseId, quantity: ligne.quantity, reference: "test:rollback" },
    });
    expect(retour.statusCode).toBe(200);
  });

  it("refuse une quantité inférieure au stock déjà réservé (409)", async () => {
    const { rows } = await admin.query<{ product_id: number; warehouse_id: number; version: number; reserved: number }>(
      `SELECT product_id, warehouse_id, version, reserved FROM inventory.stock
        WHERE reserved > 0 ORDER BY reserved DESC LIMIT 1`,
    );
    const ligne = rows[0]!;
    const res = await app.inject({
      method: "PUT",
      url: `/v1/inventory/${ligne.product_id}`,
      headers: { "if-match": String(ligne.version) },
      payload: { warehouseId: ligne.warehouse_id, quantity: ligne.reserved - 1 },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain("réservé");
  });
});

describe("POST /v1/inventory — création de ligne", () => {
  const productId = 99901;

  it("crée la ligne (201) puis renvoie 200 si la requête est rejouée", async () => {
    const payload = { productId, warehouseId: 1, quantity: 25, safetyStock: 5 };

    const premier = await app.inject({ method: "POST", url: "/v1/inventory", payload });
    expect(premier.statusCode).toBe(201);
    assertMatchesContract("/v1/inventory", "post", 201, premier.json());
    expect(premier.json()).toMatchObject({ productId, quantity: 25, reserved: 0, available: 25 });

    const rejeu = await app.inject({ method: "POST", url: "/v1/inventory", payload });
    expect(rejeu.statusCode).toBe(200);
    assertMatchesContract("/v1/inventory", "post", 200, rejeu.json());
  });

  it("refuse la même clé avec d'autres valeurs (409)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory",
      payload: { productId, warehouseId: 1, quantity: 999 },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().type).toContain("already-exists");
  });

  it("refuse un entrepôt inconnu (404)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/inventory",
      payload: { productId: 99902, warehouseId: 999, quantity: 1 },
    });
    expect(res.statusCode).toBe(404);
  });

  it("refuse de supprimer une ligne qui a un historique de mouvements (409)", async () => {
    const res = await app.inject({ method: "DELETE", url: `/v1/inventory/${productId}` });
    expect(res.statusCode).toBe(409);
    expect(res.json().type).toContain("stock-has-history");
    expect(res.json().detail).toContain("archivez");
  });

  it("supprime une ligne qui n'a jamais bougé (204)", async () => {
    const vierge = 99905;
    const creation = await app.inject({
      method: "POST",
      url: "/v1/inventory",
      payload: { productId: vierge, warehouseId: 1, quantity: 0 },
    });
    expect(creation.statusCode).toBe(201);

    const res = await app.inject({ method: "DELETE", url: `/v1/inventory/${vierge}` });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");

    const apres = await app.inject({ method: "GET", url: `/v1/inventory/${vierge}` });
    expect(apres.statusCode).toBe(404);
  });

  it("refuse de supprimer un produit déjà commandé (409) — on archive, on n'efface pas", async () => {
    const { rows } = await admin.query<{ product_id: number }>(
      `SELECT product_id FROM inventory.reservations LIMIT 1`,
    );
    const res = await app.inject({ method: "DELETE", url: `/v1/inventory/${rows[0]!.product_id}` });
    expect(res.statusCode).toBe(409);
    expect(res.json().type).toContain("stock-in-use");
  });
});

describe("Sondes d'exploitation", () => {
  it("/health répond sans toucher la base", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    assertMatchesContract("/health", "get", 200, res.json());
    expect(res.json().service).toBe("stock-service");
  });

  it("/ready vérifie PostgreSQL", async () => {
    const res = await app.inject({ method: "GET", url: "/ready" });
    expect(res.statusCode).toBe(200);
    assertMatchesContract("/ready", "get", 200, res.json());
    expect(res.json().checks.postgres.status).toBe("up");
  });

  it("/metrics expose les métriques Prometheus", async () => {
    const res = await app.inject({ method: "GET", url: "/metrics" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("http_request_duration_seconds");
  });

  it("une route inconnue renvoie un 404 problem+json", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/inconnu" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
  });
});
