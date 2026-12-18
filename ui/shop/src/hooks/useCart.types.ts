import type { Product } from "@/services/catalog.types";
import type { AjoutRefuse, LignePanier } from "@/utils/panier";

export interface CartState {
  /** Lignes du panier, dans l'ordre d'ajout. */
  lignes: LignePanier[];
  /** Somme des quantités (ce qu'affiche la pastille de l'en-tête). */
  articles: number;
  /** Total en centimes, calculé sur les prix vus à l'ajout. */
  totalCents: number;
  /** `false` tant que le panier enregistré n'a pas été relu : évite de rendre
   *  un panier vide côté serveur puis de le voir sauter à l'hydratation. */
  pret: boolean;
  ajouter: (produit: Product, quantity?: number) => AjoutRefuse | undefined;
  changerQuantite: (productId: number, quantity: number) => void;
  retirer: (productId: number) => void;
  vider: () => void;
}
