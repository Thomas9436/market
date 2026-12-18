// Appels au service Stock : c'est le SEUL lien sortant du catalogue.
// Le catalogue n'accède jamais au schéma `inventory` — il passe par l'API, avec
// son jeton technique (rôle service_account), comme l'impose le contrat Stock.
import { env } from "../config/env.js";
import {
  BadRequestError,
  DependencyUnavailableError,
  ProductHasHistoryError,
} from "../exceptions/errors.js";
import { serviceToken } from "./authClient.js";
import { ServiceClient } from "./httpClient.js";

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

export interface InitialStock {
  warehouseId: number;
  quantity: number;
  safetyStock?: number | null;
}

// POST /v1/inventory est idempotent sur (productId, warehouseId) côté Stock :
// un retry ne crée pas deux lignes.
export async function createStockLine(productId: number, stock: InitialStock): Promise<void> {
  const token = await serviceToken();
  const res = await getClient().call<{ detail?: string }>({
    method: "POST",
    path: "/v1/inventory",
    idempotent: true,
    headers: { authorization: `Bearer ${token}` },
    expectedStatuses: [404, 409],
    body: {
      productId,
      warehouseId: stock.warehouseId,
      quantity: stock.quantity,
      ...(stock.safetyStock === null || stock.safetyStock === undefined
        ? {}
        : { safetyStock: stock.safetyStock }),
    },
  });

  if (res.status === 200 || res.status === 201) return;
  // 404 = entrepôt inconnu ou inactif : c'est la DEMANDE qui est fautive, pas le
  // Stock. La distinction compte : elle décide si createProduct laisse le
  // produit en attente (rejouable) ou libère son identifiant.
  if (res.status === 404) {
    throw new BadRequestError(
      `Entrepôt ${stock.warehouseId} inconnu ou inactif : ` +
        `${res.body?.detail ?? "aucune ligne de stock créée"}.`,
      { warehouseId: stock.warehouseId, productId },
    );
  }
  throw new DependencyUnavailableError(
    "stock-service",
    `Le Stock a refusé la ligne de ${productId} (${res.status}) : ` +
      `${res.body?.detail ?? "ligne déjà différente"}.`,
    { circuitState: getClient().state },
  );
}

/**
 * DELETE /v1/inventory/{productId} : c'est le Stock qui décide si un produit
 * peut disparaître (409 s'il a un historique de mouvements ou des réservations).
 * Le catalogue ne connaît pas les commandes : il ne peut pas trancher seul.
 */
export async function deleteStockLines(productId: number): Promise<boolean> {
  const token = await serviceToken();
  const res = await getClient().call<{ detail?: string }>({
    method: "DELETE",
    path: `/v1/inventory/${encodeURIComponent(productId)}`,
    idempotent: true,
    headers: { authorization: `Bearer ${token}` },
    expectedStatuses: [404, 409],
  });

  if (res.status === 204 || res.status === 200) return true;
  // 404 : aucune ligne de stock pour ce produit, rien à supprimer.
  if (res.status === 404) return false;
  if (res.status === 409) {
    throw new ProductHasHistoryError(
      productId,
      res.body?.detail ?? "le Stock a refusé la suppression.",
    );
  }
  throw new DependencyUnavailableError(
    "stock-service",
    `Suppression du stock de ${productId} impossible (${res.status}).`,
    { circuitState: getClient().state },
  );
}
