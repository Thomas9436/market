import type { CheckoutValues } from "@/features/commande/CheckoutForm";

export interface UseCheckoutResult {
  /** Lance la commande. Ne fait rien si une commande est déjà en vol. */
  commander: (valeurs: CheckoutValues) => void;
  submitting: boolean;
  error?: string;
}
