import type { OrderStatus } from "@/services/orders.types";

export interface OrderTimelineProps {
  status: OrderStatus;
  /** Facultatif : date de passage de la commande, affichée sur la 1re étape. */
  createdAt?: string;
}
