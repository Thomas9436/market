// ⚠️ SERVEUR UNIQUEMENT (importe gateway.server.ts).
// Passage de commande et suivi, par la gateway, avec le compte technique
// `svc-shop`.
//
// Pourquoi le compte technique et non celui de la personne connectée :
// `POST /v1/orders` n'autorise que `admin` et `service_account`, et **il
// n'existe aucun rôle « client »** (ADR-009). Le jeton technique porte donc
// l'APPEL, tandis que la session porte l'IDENTITÉ : la boutique transmet le
// courriel de la personne connectée, et l'API Commandes retrouve ou crée sa
// ligne dans `orders.customers` (ADR-015). Personne ne saisit de référence.
import { gatewayFetch } from "./gateway.server";
import type {
  ClientConnecte,
  CreateOrderInput,
  CreateOrderResult,
  Order,
  OrderSummary,
} from "./orders.types";

/** Limites du contrat ET de la contrainte CHECK de `orders.orders`. */
export const MAX_LIGNES = 50;
export const MAX_ARTICLES = 50;

export interface ValidationPanier {
  valide: boolean;
  message?: string;
}

/**
 * Refuse ici ce que le contrat refuserait de toute façon, mais avec une phrase
 * compréhensible. Un 400 brut de l'API ne dit rien à un client.
 */
export function validerCommande(input: CreateOrderInput): ValidationPanier {
  if (input.items.length === 0) {
    return { valide: false, message: "Le panier est vide." };
  }
  if (input.items.length > MAX_LIGNES) {
    return { valide: false, message: `Au plus ${MAX_LIGNES} lignes par commande.` };
  }
  const articles = input.items.reduce((total, ligne) => total + ligne.quantity, 0);
  if (articles > MAX_ARTICLES) {
    return { valide: false, message: `Au plus ${MAX_ARTICLES} articles par commande.` };
  }
  if (input.items.some((l) => !Number.isInteger(l.productId) || l.productId < 1)) {
    return { valide: false, message: "Identifiant produit invalide." };
  }
  if (input.items.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) {
    return { valide: false, message: "Quantité invalide." };
  }
  return { valide: true };
}

/** Message lisible tiré d'un `application/problem+json` (RFC 9457). */
async function messageDErreur(res: Response): Promise<string> {
  try {
    const probleme = (await res.json()) as { detail?: string; title?: string };
    return probleme.detail ?? probleme.title ?? `La commande a été refusée (${res.status}).`;
  } catch {
    return `La commande a été refusée (${res.status}).`;
  }
}

/**
 * Délai accordé au passage de commande. Il couvre le budget d'orders-service
 * (REQUEST_TIMEOUT_MS = 15 s : saga Catalogue → Stock → Paiement, avec
 * relances) plus une marge. Avec le délai des lectures (5 s), la boutique
 * pouvait annoncer un échec pour une commande qui aboutissait ensuite.
 */
export const DELAI_COMMANDE_MS = Number(process.env.GATEWAY_ORDER_TIMEOUT_MS ?? 16_000);

/**
 * Crée une commande. `idempotencyKey` est OBLIGATOIRE : un double clic, un
 * rechargement ou un réessai réseau ne doit pas créer deux commandes — l'API
 * renvoie alors la première (contrat `Idempotency-Key`).
 */
export async function createOrder(
  input: CreateOrderInput,
  client: ClientConnecte,
  idempotencyKey: string,
): Promise<CreateOrderResult> {
  const controle = validerCommande(input);
  if (!controle.valide) {
    return { ok: false, status: 400, message: controle.message ?? "Commande invalide." };
  }

  try {
    const res = await gatewayFetch(
      "/v1/orders",
      {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
        body: JSON.stringify({
          // Le courriel ne vient PAS du navigateur : il est lu dans la session
          // par le route handler. Un client ne peut donc pas commander au nom
          // d'un autre en modifiant sa requête.
          customerEmail: client.email,
          ...(client.fullName ? { customerName: client.fullName } : {}),
          channel: "WEB",
          ...(input.shippingCity ? { shippingCity: input.shippingCity } : {}),
          ...(input.shippingRegion ? { shippingRegion: input.shippingRegion } : {}),
          items: input.items.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        }),
      },
      DELAI_COMMANDE_MS,
    );

    if (!res.ok) return { ok: false, status: res.status, message: await messageDErreur(res) };
    return { ok: true, order: (await res.json()) as Order };
  } catch {
    // Dépassement de délai ou gateway injoignable : on ne sait PAS si la
    // commande est passée. On le dit, et la clé d'idempotence rend le réessai
    // sans danger.
    return {
      ok: false,
      status: 503,
      message:
        "La plateforme n'a pas répondu à temps. Réessayez : votre commande ne sera pas " +
        "enregistrée deux fois.",
    };
  }
}

/** Lit une commande par sa référence (`ORD-00010001`). */
export async function getOrder(orderRef: string): Promise<Order | undefined> {
  const res = await gatewayFetch(`/v1/orders/${encodeURIComponent(orderRef)}`);
  if (!res.ok) return undefined;
  return (await res.json()) as Order;
}

/**
 * Les commandes de la personne connectée, les plus récentes d'abord.
 *
 * Le filtre est son **courriel** : la boutique ne connaît pas sa référence
 * `CUS-`, et l'API la résout dans `orders.customers` (ADR-015). C'est ce qui
 * permet de retrouver ses commandes depuis n'importe quel appareil, là où le
 * cookie du navigateur ne suivait pas.
 *
 * Le courriel vient TOUJOURS de la session (cookie httpOnly), jamais d'un
 * paramètre d'URL : sans cela, le compte technique laisserait lire les
 * commandes de n'importe qui.
 */
export async function listMyOrders(
  email: string,
  limit = 20,
): Promise<{ items: OrderSummary[]; total: number }> {
  const res = await gatewayFetch(
    `/v1/orders?customerEmail=${encodeURIComponent(email)}&limit=${limit}`,
  );
  if (!res.ok) return { items: [], total: 0 };
  const corps = (await res.json()) as { items: OrderSummary[]; total: number };
  return { items: corps.items ?? [], total: corps.total ?? 0 };
}
