import type { Product } from "@/services/catalog.types";

export interface ProductListProps {
  products: Product[];
  total: number;
  loading: boolean;
  error?: string;
  onRetry: () => void;
  /** Texte recherché, pour personnaliser le message « aucun résultat ». */
  searchText?: string;
  /** Rubrique filtrée, pour proposer de l'enlever quand c'est vide. */
  category?: string;
  onClearFilters?: () => void;
  /** Il reste des produits à charger : affiche « Voir plus ». */
  hasMore?: boolean;
  /** Page suivante en cours de chargement. */
  loadingMore?: boolean;
  onLoadMore?: () => void;
}
