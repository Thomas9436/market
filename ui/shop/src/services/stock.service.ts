// ⚠️ SERVEUR UNIQUEMENT (importe gateway.server.ts).
// Disponibilité réelle d'un produit, lue sur l'API Stock à travers la gateway.
// Le compte technique `svc-shop` a le scope `inventory:read`, et l'opération
// `getInventory` autorise bien le rôle `service_account` (voir la matrice RBAC
// du CLAUDE.md) : c'est de la VRAIE donnée, pas un badge décoratif.
import { gatewayFetch } from "./gateway.server";
import type { Availability, ProductInventory } from "./stock.types";

/** En dessous de ce seuil, on affiche « dernières pièces » plutôt qu'un nombre. */
export const SEUIL_STOCK_FAIBLE = 10;

export function levelFor(available: number, safetyStock: number): Availability["level"] {
  if (available <= 0) return "out-of-stock";
  // Le seuil de sécurité vient du Stock : un produit sous ce seuil est en
  // tension pour la logistique, autant le dire au client.
  if (available <= Math.max(safetyStock, SEUIL_STOCK_FAIBLE)) return "low";
  return "in-stock";
}

/**
 * Jamais d'erreur remontée à l'appelant : une vitrine doit s'afficher même si
 * le Stock est indisponible. Dans ce cas la disponibilité est `unknown` et
 * l'interface n'affiche simplement rien.
 */
export async function getAvailability(productId: number): Promise<Availability> {
  if (!Number.isInteger(productId) || productId < 1) {
    return { level: "unknown", available: null };
  }

  try {
    const res = await gatewayFetch(`/v1/inventory/${productId}`);
    if (res.status === 404) return { level: "out-of-stock", available: 0 };
    if (!res.ok) return { level: "unknown", available: null };

    const stock = (await res.json()) as ProductInventory;
    return {
      level: levelFor(stock.available, stock.safetyStock),
      available: stock.available,
    };
  } catch {
    return { level: "unknown", available: null };
  }
}
