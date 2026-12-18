import type { SalesHistory } from "@/services/dashboard.types";

export interface SalesHistoryProps {
  historique: SalesHistory;
  /** Noms des produits du classement, lus au catalogue (id → nom). */
  nomsProduits: Readonly<Record<number, { name: string }>>;
}
