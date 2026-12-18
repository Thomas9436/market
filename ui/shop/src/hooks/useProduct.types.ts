import type { Product } from "@/services/catalog.types";

export interface UseProductResult {
  product?: Product;
  loading: boolean;
  /** Vrai quand le produit est inconnu ou archivé (404 du BFF). */
  notFound: boolean;
  error?: string;
}
