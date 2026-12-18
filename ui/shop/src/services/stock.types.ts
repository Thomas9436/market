// Formes renvoyées par l'API REST du Stock (contracts/openapi/stock.v1.yaml,
// opération `getInventory`). Seul ce qui sert à la vitrine est repris.

export interface ProductInventory {
  productId: number;
  quantity: number;
  reserved: number;
  available: number;
  safetyStock: number;
  lowSomewhere: boolean;
}

/** Ce que la fiche produit affiche : une intention, pas un chiffre brut. */
export type AvailabilityLevel = "in-stock" | "low" | "out-of-stock" | "unknown";

export interface Availability {
  level: AvailabilityLevel;
  /** Disponible à la vente, `null` si le Stock n'a pas répondu. */
  available: number | null;
}
