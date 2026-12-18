import type { CreationProduit } from "@/hooks/useCatalogueAdmin.types";

export interface ProductFormProps {
  onCreer: (entree: CreationProduit) => Promise<void>;
  envoi: boolean;
}
