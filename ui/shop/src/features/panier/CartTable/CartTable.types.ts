import type { LignePanier } from "@/utils/panier";

export interface CartTableProps {
  lignes: LignePanier[];
  onChangeQuantite: (productId: number, quantity: number) => void;
  onRetirer: (productId: number) => void;
}
