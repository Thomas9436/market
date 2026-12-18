import type { OrderSummary } from "@/services/orders.types";

export interface UseMyOrdersResult {
  commandes: OrderSummary[];
  total: number;
  chargement: boolean;
  /** Vrai si le serveur a répondu 401 : personne n'est connecté. */
  nonConnecte: boolean;
  erreur?: string;
  recharger: () => void;
}
