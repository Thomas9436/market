import type { Order } from "@/services/orders.types";

export interface UseOrderResult {
  order?: Order;
  loading: boolean;
  /** La commande existe peut-être, mais pas pour CE navigateur. */
  forbidden: boolean;
  notFound: boolean;
  error?: string;
}
