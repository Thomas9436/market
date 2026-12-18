// Traduction document MongoDB (snake_case) <-> type GraphQL (camelCase, décrit
// par contracts/graphql/catalog.graphql). Aucune autre couche ne fait ce passage.
import type { ProductDocument, ProductStatus } from "../entities/product.entity.js";

export interface ProductDto {
  productId: number;
  sku: string;
  name: string;
  slug: string;
  brand: string;
  category: string;
  subcategory: string | null;
  description: string | null;
  priceCents: number;
  currency: string;
  status: ProductStatus;
  attributes: Record<string, unknown>;
  tags: string[];
  rating: { average: number; count: number } | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

const iso = (d: Date | string | null | undefined): string | null => {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export function toProductDto(doc: ProductDocument): ProductDto {
  return {
    productId: doc.product_id,
    sku: doc.sku,
    name: doc.name,
    slug: doc.slug,
    brand: doc.brand,
    category: doc.category,
    subcategory: doc.subcategory ?? null,
    description: doc.description ?? null,
    // Prix déjà en centimes en base : aucune conversion, donc aucun arrondi.
    priceCents: doc.price_cents,
    currency: doc.currency,
    status: doc.status,
    attributes: doc.attributes ?? {},
    tags: doc.tags ?? [],
    rating: doc.rating ? { average: doc.rating.average, count: doc.rating.count } : null,
    createdAt: iso(doc.created_at) ?? new Date(0).toISOString(),
    updatedAt: iso(doc.updated_at) ?? new Date(0).toISOString(),
    archivedAt: iso(doc.archived_at),
  };
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}
