import type { Product } from "@/services/catalog.types";

export interface UseProductFeedParams {
  text?: string;
  category?: string;
}

export interface UseProductFeedResult {
  products: Product[];
  total: number;
  /** Première page en cours de chargement (la grille est vide). */
  loading: boolean;
  /** Page suivante en cours de chargement (la grille reste affichée). */
  loadingMore: boolean;
  error?: string;
  /** Il reste des produits à charger. */
  hasMore: boolean;
  loadMore: () => void;
  refetch: () => void;
}
