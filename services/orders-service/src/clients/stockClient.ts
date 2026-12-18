import { env } from "../config/env.js";
import { DependencyUnavailableError, InsufficientStockError } from "../exceptions/errors.js";
import { ServiceClient } from "./httpClient.js";
import { serviceToken } from "./authClient.js";

export interface ReservationLine {
  productId: number;
  warehouseId: number;
  quantity: number;
}

let client: ServiceClient | undefined;

function getClient(): ServiceClient {
  client ??= new ServiceClient("stock-service", env().STOCK_SERVICE_URL);
  return client;
}

export function resetStockClient(): void {
  client = undefined;
}

export function stockCircuitState(): string {
  return getClient().state;
}

// Retry autorisé : la réservation est idempotente par construction côté Stock
// (UNIQUE sur order_id, product_id, warehouse_id).
export async function reserve(params: {
  orderId: number;
  preferredRegion?: string | null;
  items: readonly { productId: number; quantity: number }[];
}): Promise<ReservationLine[]> {
  const token = await serviceToken();
  const res = await getClient().call<{ reservations?: ReservationLine[]; detail?: string; shortages?: unknown }>({
    method: "POST",
    path: "/v1/inventory/reservations",
    idempotent: true,
    headers: { authorization: `Bearer ${token}` },
    expectedStatuses: [409],
    body: {
      orderId: params.orderId,
      ...(params.preferredRegion ? { preferredRegion: params.preferredRegion } : {}),
      items: params.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    },
  });

  if (res.status === 409) {
    throw new InsufficientStockError(
      res.body?.detail ?? "Stock insuffisant : commande annulée, aucun stock réservé.",
      res.body?.shortages,
    );
  }
  if (res.status !== 200 && res.status !== 201) {
    throw new DependencyUnavailableError("stock-service", `Réservation refusée (${res.status}).`, {
      circuitState: getClient().state,
    });
  }
  return res.body?.reservations ?? [];
}

// Compensation : idempotente côté Stock, donc on peut réessayer sans risque.
export async function release(orderId: number, reason: string): Promise<void> {
  const token = await serviceToken();
  await getClient().call({
    method: "POST",
    path: `/v1/inventory/reservations/${orderId}/release`,
    idempotent: true,
    headers: { authorization: `Bearer ${token}` },
    expectedStatuses: [404, 409],
    body: { reason },
  });
}
