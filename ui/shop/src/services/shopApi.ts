// Côté NAVIGATEUR. Appelle le BFF de la boutique (/api/...), jamais la gateway
// en direct : aucun jeton ne circule dans le navigateur.
import type {
  CategoryCount,
  Product,
  ProductPage,
  SearchProductsParams,
} from "./catalog.types";
import type { CreateOrderInput, Order } from "./orders.types";
import type { Availability } from "./stock.types";

export class ShopApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ShopApiError";
  }
}

async function lire<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { accept: "application/json" } });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new ShopApiError(detail || `Requête échouée (${res.status}).`, res.status);
  }
  return (await res.json()) as T;
}

export function buildProductsQuery(params: SearchProductsParams): string {
  const q = new URLSearchParams();
  if (params.text?.trim()) q.set("text", params.text.trim());
  if (params.category?.trim()) q.set("category", params.category.trim());
  if (params.limit !== undefined) q.set("limit", String(params.limit));
  if (params.offset !== undefined) q.set("offset", String(params.offset));
  const chaine = q.toString();
  return chaine ? `/api/products?${chaine}` : "/api/products";
}

export function fetchProducts(
  params: SearchProductsParams = {},
  signal?: AbortSignal,
): Promise<ProductPage> {
  return lire<ProductPage>(buildProductsQuery(params), signal);
}

export function fetchProduct(productId: number, signal?: AbortSignal): Promise<Product> {
  return lire<Product>(`/api/products/${productId}`, signal);
}

export async function fetchCategories(signal?: AbortSignal): Promise<CategoryCount[]> {
  const reponse = await lire<{ items: CategoryCount[] }>("/api/categories", signal);
  return reponse.items;
}

export function fetchAvailability(
  productId: number,
  signal?: AbortSignal,
): Promise<Availability> {
  return lire<Availability>(`/api/products/${productId}/availability`, signal);
}

/**
 * Passe la commande. La clé d'idempotence vient de l'appelant et NE CHANGE PAS
 * entre deux réessais du même panier : c'est ce qui garantit qu'un double clic
 * ou une reprise après coupure ne crée pas deux commandes (contrat
 * `Idempotency-Key` d'orders-service).
 */
export async function createOrder(
  input: CreateOrderInput,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<Order> {
  const res = await fetch("/api/orders", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "idempotency-key": idempotencyKey,
    },
    body: JSON.stringify(input),
    signal,
  });

  if (!res.ok) {
    const probleme = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ShopApiError(
      probleme.message ?? `Commande refusée (${res.status}).`,
      res.status,
    );
  }
  return (await res.json()) as Order;
}

/** Suivi d'une commande. Le BFF ne sert que celles passées depuis ce navigateur. */
export function fetchOrder(orderRef: string, signal?: AbortSignal): Promise<Order> {
  return lire<Order>(`/api/orders/${encodeURIComponent(orderRef)}`, signal);
}
