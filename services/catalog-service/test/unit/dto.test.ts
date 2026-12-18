import { describe, expect, it } from "vitest";
import { slugify, toProductDto } from "../../src/dto/product.dto.js";
import type { ProductDocument } from "../../src/entities/product.entity.js";

const doc: ProductDocument = {
  product_id: 42,
  sku: "TEL-SAM-00042",
  name: "Téléphone Samsung Galaxy",
  slug: "telephone-samsung-galaxy",
  brand: "Samsung",
  category: "Téléphonie",
  subcategory: "Smartphone",
  description: "Smartphone 5G",
  price_cents: 59990,
  currency: "EUR",
  status: "active",
  attributes: { couleur: "noir", stockage_go: 256 },
  tags: ["telephonie", "samsung"],
  rating: { average: 4.5, count: 120 },
  popularity: 1.2,
  created_at: new Date("2026-01-15T10:00:00.000Z"),
  updated_at: new Date("2026-02-01T10:00:00.000Z"),
  archived_at: null,
};

describe("toProductDto()", () => {
  it("passe du snake_case MongoDB au camelCase du contrat", () => {
    const dto = toProductDto(doc);
    expect(dto.productId).toBe(42);
    expect(dto.priceCents).toBe(59990);
    expect(dto.createdAt).toBe("2026-01-15T10:00:00.000Z");
    expect(dto.archivedAt).toBeNull();
    expect(dto.attributes).toEqual({ couleur: "noir", stockage_go: 256 });
  });

  it("garde le prix en centimes, sans flottant", () => {
    const dto = toProductDto({ ...doc, price_cents: 1 });
    expect(dto.priceCents).toBe(1);
    expect(Number.isInteger(dto.priceCents)).toBe(true);
  });

  it("remplace les champs absents par null ou un tableau vide", () => {
    const minimal = { ...doc };
    delete minimal.subcategory;
    delete minimal.description;
    delete minimal.tags;
    delete minimal.rating;
    const dto = toProductDto(minimal);
    expect(dto.subcategory).toBeNull();
    expect(dto.description).toBeNull();
    expect(dto.rating).toBeNull();
    expect(dto.tags).toEqual([]);
  });

  it("date d'archivage convertie quand le produit est archivé", () => {
    const dto = toProductDto({ ...doc, status: "inactive", archived_at: new Date("2026-03-01T00:00:00.000Z") });
    expect(dto.status).toBe("inactive");
    expect(dto.archivedAt).toBe("2026-03-01T00:00:00.000Z");
  });
});

describe("slugify()", () => {
  it("retire les accents et la ponctuation", () => {
    expect(slugify("Téléphone Samsung Galaxy S24+")).toBe("telephone-samsung-galaxy-s24");
  });

  it("ne laisse ni tiret en tête ni en fin", () => {
    expect(slugify("  -- Écran 27\" --  ")).toBe("ecran-27");
  });
});
