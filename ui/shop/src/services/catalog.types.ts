// Formes renvoyées par l'API GraphQL du catalogue, telles que les décrit
// contracts/graphql/catalog.graphql. Partagées entre le serveur (services) et
// le navigateur (hooks) : une seule définition, pas deux qui divergent.

export type ProductStatus = "active" | "inactive";

export interface ProductRating {
  average: number;
  count: number;
}

export interface Product {
  /** Entier positif, partagé avec PostgreSQL (lien logique). */
  productId: number;
  sku: string;
  name: string;
  slug: string;
  brand: string;
  category: string;
  subcategory?: string | null;
  description?: string | null;
  /** Prix en CENTIMES (entier) : jamais de flottant pour un montant. */
  priceCents: number;
  currency: string;
  status: ProductStatus;
  attributes: Record<string, unknown>;
  tags: string[];
  rating?: ProductRating | null;
}

export interface ProductPage {
  items: Product[];
  total: number;
  limit: number;
  offset: number;
}

export interface SearchProductsParams {
  text?: string;
  category?: string;
  limit?: number;
  offset?: number;
}

/** Rubrique du catalogue, avec son nombre de produits en vente. */
export interface CategoryCount {
  category: string;
  total: number;
}
