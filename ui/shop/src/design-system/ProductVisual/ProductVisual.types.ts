export interface ProductVisualSubject {
  productId: number;
  name: string;
  brand: string;
  category: string;
  /** Facultative : affine la teinte à l'intérieur d'une grosse catégorie. */
  subcategory?: string | null;
}

export interface ProductVisualProps {
  product: ProductVisualSubject;
  /** `card` dans la grille, `hero` sur la fiche produit (monogramme plus grand). */
  size?: "card" | "hero";
}
