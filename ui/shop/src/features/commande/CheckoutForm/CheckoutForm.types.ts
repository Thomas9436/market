export interface CheckoutValues {
  shippingCity: string;
  shippingRegion: string;
}

export interface CheckoutFormProps {
  /** Total du panier en centimes, affiché sur le bouton. */
  totalCents: number;
  currency: string;
  /** Appelé seulement si la saisie est valide côté écran. */
  onSubmit: (valeurs: CheckoutValues) => void;
  submitting?: boolean;
  /** Message renvoyé par la plateforme (paiement refusé, stock insuffisant…). */
  errorMessage?: string;
  /**
   * Nom ou courriel de la personne connectée, affiché pour qu'elle sache au nom
   * de qui part la commande. Purement informatif : l'identité réelle est lue
   * dans la session, côté serveur.
   */
  acheteur?: string;
}
