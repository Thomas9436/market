import type { CatalogProduct } from "@/services/dashboard.types";

export interface CreationProduit {
  sku: string;
  name: string;
  brand: string;
  category: string;
  priceCents: number;
  description?: string;
  initialStock?: { warehouseId: number; quantity: number; safetyStock?: number };
}

export interface ModificationProduit {
  name?: string;
  priceCents?: number;
  category?: string;
  brand?: string;
  description?: string;
}

export interface UseCatalogueAdminResult {
  produits: CatalogProduct[];
  total: number;
  chargement: boolean;
  erreur?: { status: number; message: string };
  /** Message de la dernière opération réussie (création, modification, archivage). */
  succes?: string;
  /** Opération en cours : désactive les boutons sans geler l'écran. */
  envoi: boolean;
  recharger: () => void;
  creer: (entree: CreationProduit) => Promise<void>;
  modifier: (productId: number, entree: ModificationProduit) => Promise<void>;
  archiver: (productId: number) => Promise<void>;
}
