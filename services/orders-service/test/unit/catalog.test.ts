import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { priceItems, resetCatalogClient } from "../../src/clients/catalogClient.js";
import { resetEnvCache } from "../../src/config/env.js";

// Le mode stub lit le vrai catalogue généré : c'est la même source de product_id
// que PostgreSQL et MongoDB.
beforeAll(() => {
  process.env.PG_SVC_ORDERS_PASSWORD = "test";
  process.env.AUTH_DISABLED = "true";
  process.env.CATALOG_MODE = "stub";
  process.env.CATALOG_SEED_FILE = join(
    import.meta.dirname,
    "../../../../data/seed/catalog_products.json",
  );
  resetEnvCache();
  resetCatalogClient();
});

describe("priceItems() en mode stub", () => {
  it("renvoie le prix et le nom du catalogue", async () => {
    const prices = await priceItems([{ productId: 1, quantity: 1 }]);
    const product = prices.get(1)!;
    expect(product.priceCents).toBeGreaterThan(0);
    expect(product.name.length).toBeGreaterThan(0);
    expect(product.status).toBe("active");
  });

  it("refuse un produit inconnu (422)", async () => {
    await expect(priceItems([{ productId: 99999, quantity: 1 }])).rejects.toThrow(/inconnu/);
  });

  it("refuse un produit archivé (422)", async () => {
    const { readFileSync } = await import("node:fs");
    const raw = JSON.parse(
      readFileSync(process.env.CATALOG_SEED_FILE as string, "utf8"),
    ) as { product_id: number; status: string }[];
    const archive = raw.find((p) => p.status !== "active")!;
    await expect(priceItems([{ productId: archive.product_id, quantity: 1 }])).rejects.toThrow(
      /archivé/,
    );
  });

  it("dédoublonne les identifiants demandés", async () => {
    const prices = await priceItems([
      { productId: 1, quantity: 1 },
      { productId: 1, quantity: 2 },
    ]);
    expect(prices.size).toBe(1);
  });
});
