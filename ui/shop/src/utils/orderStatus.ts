import type { OrderStatus } from "@/services/orders.types";

/**
 * Tout ce que l'interface dit d'un état de commande, au même endroit.
 *
 * Avant, ces libellés vivaient dans le récapitulatif de commande : l'écran
 * « mes commandes » en avait besoin aussi, et deux copies auraient fini par
 * se contredire.
 */
export const LIBELLE_STATUT: Record<OrderStatus, string> = {
  PENDING: "En cours de traitement",
  STOCK_RESERVED: "Stock réservé",
  PAID: "Payée",
  PAYMENT_FAILED: "Paiement refusé",
  IN_PREPARATION: "En préparation",
  SHIPPED: "Expédiée",
  DELIVERED: "Livrée",
  CANCELLED: "Annulée",
};

/** Libellé court, pour les pastilles et les filtres du dashboard. */
export const LIBELLE_COURT: Record<OrderStatus, string> = {
  PENDING: "En attente",
  STOCK_RESERVED: "Stock réservé",
  PAID: "Payée",
  PAYMENT_FAILED: "Paiement refusé",
  IN_PREPARATION: "En préparation",
  SHIPPED: "Expédiée",
  DELIVERED: "Livrée",
  CANCELLED: "Annulée",
};

/** Ce que le client doit comprendre, sans jargon et sans fausse promesse. */
export const EXPLICATION_STATUT: Record<OrderStatus, string> = {
  PENDING:
    "Le stock est réservé et le paiement est en cours de vérification. Cet écran se met à jour au rechargement.",
  STOCK_RESERVED:
    "Les articles sont réservés dans l'entrepôt, le paiement va être présenté.",
  PAID: "Le paiement est accepté et le stock est sorti des entrepôts. Vous recevrez l'expédition sous peu.",
  PAYMENT_FAILED:
    "Le paiement a été refusé : vous n'avez pas été débité, et le stock réservé a été rendu automatiquement. Vous pouvez repasser commande.",
  IN_PREPARATION: "Votre colis est en cours de préparation dans l'entrepôt.",
  SHIPPED: "Votre commande est partie de l'entrepôt.",
  DELIVERED: "Votre commande est arrivée.",
  CANCELLED: "Cette commande a été annulée et le stock réservé a été rendu.",
};

/** Traduit la raison technique stockée en base en une phrase pour un client. */
export const RAISON_ECHEC: Record<string, string> = {
  amount_above_limit:
    "Le montant dépasse le plafond d'autorisation de 200 € appliqué par le service Paiement.",
  insufficient_stock:
    "Un article n'était plus disponible en quantité suffisante au moment du paiement.",
};

export type TonStatut = "attente" | "succes" | "echec";

export function tonStatut(status: OrderStatus): TonStatut {
  if (status === "PAYMENT_FAILED" || status === "CANCELLED") return "echec";
  if (status === "PAID" || status === "SHIPPED" || status === "DELIVERED") return "succes";
  return "attente";
}

/**
 * Les étapes montrées au client. `STOCK_RESERVED` et `PENDING` sont la même
 * étape à ses yeux : il n'a pas à connaître le découpage de la saga.
 */
export const ETAPES: { cle: string; libelle: string; statuts: OrderStatus[] }[] = [
  { cle: "recue", libelle: "Commande reçue", statuts: ["PENDING", "STOCK_RESERVED"] },
  { cle: "payee", libelle: "Paiement accepté", statuts: ["PAID"] },
  { cle: "preparation", libelle: "En préparation", statuts: ["IN_PREPARATION"] },
  { cle: "expediee", libelle: "Expédiée", statuts: ["SHIPPED"] },
  { cle: "livree", libelle: "Livrée", statuts: ["DELIVERED"] },
];

/**
 * Rang de l'étape atteinte, ou `-1` si la commande s'est arrêtée en route.
 * Une commande refusée ou annulée n'a pas une étape « en retard » : elle a
 * quitté le parcours, et le dire autrement serait mensonger.
 */
export function etapeAtteinte(status: OrderStatus): number {
  if (status === "PAYMENT_FAILED" || status === "CANCELLED") return -1;
  return ETAPES.findIndex((etape) => etape.statuts.includes(status));
}

/** Une commande « en cours » : ni livrée, ni refusée, ni annulée. */
export function estEnCours(status: OrderStatus): boolean {
  return !["DELIVERED", "PAYMENT_FAILED", "CANCELLED"].includes(status);
}
