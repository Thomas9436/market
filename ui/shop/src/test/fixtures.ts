import type { Product, ProductPage } from "@/services/catalog.types";

/** Produit de test minimal mais conforme au contrat GraphQL. */
export function unProduit(surcharge: Partial<Product> = {}): Product {
  return {
    productId: 42,
    sku: "AUD-ARI-00042",
    name: "Casque audio Aria X",
    slug: "casque-audio-aria-x",
    brand: "Aria",
    category: "Audio",
    subcategory: "Casque audio",
    description: "Casque de test.",
    priceCents: 1995,
    currency: "EUR",
    status: "active",
    attributes: { couleur: "Noir" },
    tags: ["audio"],
    rating: { average: 4.2, count: 18 },
    ...surcharge,
  };
}

export function unePage(items: Product[] = [unProduit()]): ProductPage {
  return { items, total: items.length, limit: 24, offset: 0 };
}
