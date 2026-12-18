// Formes échangées avec l'API Commandes (contracts/openapi/orders.v1.yaml).
// Seul ce dont la boutique a besoin est repris ; les montants sont en CENTIMES
// entiers, comme partout dans le projet.

/**
 * Les huit états du contrat (`contracts/openapi/orders.v1.yaml`), dans
 * l'ordre de la saga puis de la logistique. Il en manquait deux ici
 * (`STOCK_RESERVED`, `IN_PREPARATION`) : une commande dans l'un de ces états
 * s'affichait sans libellé.
 */
export type OrderStatus =
  | "PENDING"
  | "STOCK_RESERVED"
  | "PAID"
  | "PAYMENT_FAILED"
  | "IN_PREPARATION"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderLine {
  lineNo: number;
  productId: number;
  productNameSnapshot: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  warehouseId: number | null;
}

export interface Order {
  orderId: number;
  orderRef: string;
  customerRef: string;
  status: OrderStatus;
  channel: string;
  itemCount: number;
  totalCents: number;
  currency: string;
  shippingCity: string | null;
  shippingRegion: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderLine[];
}

/**
 * Résumé d'une commande, tel que `GET /v1/orders` le renvoie (vue
 * `orders.v_recent_orders`). Le nom du client y est déjà abrégé par la base :
 * l'écran n'a pas besoin du nom complet.
 */
export interface OrderSummary {
  orderId: number;
  orderRef: string;
  createdAt: string;
  status: OrderStatus;
  totalCents: number;
  itemCount: number;
  channel: string;
  customerRef: string;
  customerDisplay: string;
  shippingRegion: string | null;
}

/**
 * Ce que la page panier envoie au BFF. Aucun prix : ils viennent du Catalogue.
 * Aucune identité non plus — **le navigateur ne dit pas qui commande** : le BFF
 * lit la session (cookie `httpOnly`) et transmet le courriel de la personne
 * connectée à l'API Commandes (ADR-015).
 */
export interface CreateOrderInput {
  shippingCity?: string;
  shippingRegion?: string;
  items: { productId: number; quantity: number }[];
}

/** Identité résolue côté serveur, ajoutée au corps envoyé à la gateway. */
export interface ClientConnecte {
  email: string;
  fullName?: string;
}

/**
 * Résultat d'une création de commande. Le refus de paiement n'est PAS une
 * erreur technique : la saga s'est déroulée correctement, le stock a été rendu,
 * et la commande existe avec le statut `PAYMENT_FAILED`. L'écran doit le dire,
 * pas afficher « une erreur est survenue ».
 */
export type CreateOrderResult =
  | { ok: true; order: Order }
  | { ok: false; status: number; message: string };
