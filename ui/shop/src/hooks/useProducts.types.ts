import type { Product, SearchProductsParams } from "@/services/catalog.types";

export interface UseProductsResult {
  products: Product[];
  total: number;
  loading: boolean;
  /** Message prêt à afficher, ou `undefined` si tout va bien. */
  error?: string;
  /** Relance la requête (bouton « Réessayer »). */
  refetch: () => void;
}

export type UseProductsParams = SearchProductsParams;
