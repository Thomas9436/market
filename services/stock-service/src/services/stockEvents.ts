import type { PoolClient } from "pg";
import type { MovementReason, StockRow } from "../entities/inventory.entity.js";
import { insertEvent } from "../repositories/outbox.repository.js";

/**
 * Nature du mouvement telle que la publie l'événement, d'après
 * [`contracts/events/stock_changed.json`](../../../../contracts/events/stock_changed.json).
 *
 * Ce vocabulaire est celui du CYCLE DE VIE DU STOCK, pas celui de la colonne
 * `inventory.stock_movements.reason` : une réservation et une libération ne
 * déplacent aucune marchandise (elles ne créent donc pas de mouvement en base)
 * mais changent `available`, et c'est `available` qui décide d'une rupture.
 */
export type StockMovementType = "RESERVE" | "RELEASE" | "CONSUME" | "RESTOCK" | "ADJUST";

/** Traduit la raison stockée en base vers le vocabulaire du contrat. */
export function toMovementType(reason: MovementReason): StockMovementType {
  return reason === "RESTOCK" ? "RESTOCK" : "ADJUST";
}

/**
 * Écrit l'événement `stock_changed` dans l'outbox, DANS la transaction du
 * mouvement. Toutes les écritures d'événement de stock passent ici : la charge
 * utile n'est construite qu'à un seul endroit, donc il n'y a qu'un seul endroit
 * à corriger si le contrat change.
 *
 * `quantityDelta` est la variation de la quantité PHYSIQUE : il vaut donc 0 pour
 * une réservation ou une libération, qui ne font que déplacer du `reserved`.
 * L'état complet après mouvement (`quantity`, `reserved`, `available`) est
 * toujours dans la charge utile, pour qu'un consommateur n'ait pas à cumuler les
 * deltas — et donc à ne jamais se tromper s'il a manqué un message.
 */
export async function recordStockChanged(
  client: PoolClient,
  change: {
    row: StockRow;
    movementType: StockMovementType;
    quantityDelta: number;
    orderId?: number | null;
  },
): Promise<void> {
  const { row } = change;
  await insertEvent(client, {
    // Clé de partition : l'entrepôt (contrat x-partition-key).
    aggregateId: row.warehouse_id,
    eventType: "stock_changed",
    payload: {
      warehouse_id: row.warehouse_id,
      product_id: row.product_id,
      movement_type: change.movementType,
      quantity_delta: change.quantityDelta,
      quantity: row.quantity,
      reserved: row.reserved,
      available: row.available,
      order_id: change.orderId ?? null,
    },
  });
}
