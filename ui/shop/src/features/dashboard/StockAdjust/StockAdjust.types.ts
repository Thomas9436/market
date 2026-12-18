import type {
  LigneStock,
  MotifAjustement,
  ProblemeStock,
  StockProduit,
} from "@/hooks/useStockProduit.types";

/** Un produit proposé en un clic : ceux que le flux signale en tension. */
export interface ProduitEnTension {
  productId: number;
  libelle: string;
  disponible?: number | null;
}

export interface StockAdjustProps {
  /** Produits en rupture ou rupture proche (alertes du flux de stock). */
  enTension: ProduitEnTension[];
  /** Codes des entrepôts (`WH-PAR-N`…) par identifiant, pour lire le tableau. */
  codesEntrepots: Record<number, string>;
  produitChoisi?: number;
  onChoisir: (productId: number) => void;
  stock?: StockProduit;
  chargement: boolean;
  erreur?: ProblemeStock;
  succes?: string;
  envoi: boolean;
  onAjuster: (ligne: LigneStock, nouvelleQuantite: number, motif: MotifAjustement) => void;
}
