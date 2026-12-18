import type { OrderDetailRow, OrderJourney } from "@/services/dashboard.types";

export interface OrderJourneyProps {
  /** Détail de la commande (API Commandes) : la saga dans PostgreSQL. */
  commande?: OrderDetailRow;
  /** Ce que Kafka et le Lakehouse en ont fait. */
  parcours?: OrderJourney;
  /** Lien vers la trace dans Grafana/Tempo (construit par l'appelant). */
  lienTrace?: (traceId: string) => string;
}
