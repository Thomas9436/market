/** Une ligne de stock (produit × entrepôt) telle que la rend `GET /v1/inventory/{productId}`. */
export interface LigneStock {
  warehouseId: number;
  quantity: number;
  reserved: number;
  available: number;
  safetyStock: number;
  /** Version de la ligne : renvoyée en `If-Match` pour l'ajuster (verrou optimiste). */
  version: number;
  updatedAt: string;
}

export interface StockProduit {
  productId: number;
  quantity: number;
  reserved: number;
  available: number;
  safetyStock: number;
  lowSomewhere: boolean;
  warehouses: LigneStock[];
}

export type MotifAjustement = "RESTOCK" | "ADJUSTMENT" | "RETURN";

export interface ProblemeStock {
  status: number;
  message: string;
  /** Vrai si l'erreur vient de la LECTURE du stock (et non d'un ajustement). */
  lecture?: boolean;
}

export interface UseStockProduitResult {
  stock?: StockProduit;
  chargement: boolean;
  erreur?: ProblemeStock;
  /** Message du dernier ajustement réussi. */
  succes?: string;
  /** Ajustement en cours : désactive les boutons. */
  envoi: boolean;
  ajuster: (ligne: LigneStock, nouvelleQuantite: number, motif: MotifAjustement) => Promise<void>;
}
