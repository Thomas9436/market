import type { Product } from "@/services/catalog.types";

export interface AddToCartProps {
  product: Product;
  /** Produit épuisé : le bouton le dit au lieu de disparaître. */
  soldOut?: boolean;
  /** Disponible en entrepôt, pour ne pas laisser commander plus que ça. */
  available?: number | null;
}
