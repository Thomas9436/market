import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { StockLineDto } from "../dto/inventory.dto.js";
import type {
  MovementReason,
  ProductAvailabilityRow,
  StockRow,
} from "../entities/inventory.entity.js";

const STOCK_COLUMNS = `product_id, warehouse_id, quantity, reserved, available, safety_stock, version, updated_at`;

export function toStockLineDto(row: StockRow): StockLineDto {
  return {
    productId: row.product_id,
    warehouseId: row.warehouse_id,
    quantity: row.quantity,
    reserved: row.reserved,
    available: row.available,
    safetyStock: row.safety_stock,
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function findStockByProduct(productId: number): Promise<StockRow[]> {
  return query<StockRow>(
    `SELECT ${STOCK_COLUMNS} FROM inventory.stock WHERE product_id = $1 ORDER BY warehouse_id`,
    [productId],
  );
}

export async function findStockLine(productId: number, warehouseId: number): Promise<StockRow | undefined> {
  const rows = await query<StockRow>(
    `SELECT ${STOCK_COLUMNS} FROM inventory.stock WHERE product_id = $1 AND warehouse_id = $2`,
    [productId, warehouseId],
  );
  return rows[0];
}

export async function findAvailability(productId: number): Promise<ProductAvailabilityRow | undefined> {
  const rows = await query<ProductAvailabilityRow>(
    `SELECT product_id, quantity, reserved, available, safety_stock, low_somewhere, warehouses
       FROM inventory.v_product_availability WHERE product_id = $1`,
    [productId],
  );
  return rows[0];
}

export async function findLowStock(limit: number, warehouseId?: number): Promise<StockRow[]> {
  return query<StockRow>(
    `SELECT ${STOCK_COLUMNS}
       FROM inventory.stock
      WHERE available <= safety_stock
        AND ($2::smallint IS NULL OR warehouse_id = $2)
      ORDER BY (available - safety_stock) ASC, product_id
      LIMIT $1`,
    [limit, warehouseId ?? null],
  );
}

export async function insertStockLine(
  client: PoolClient,
  line: { productId: number; warehouseId: number; quantity: number; safetyStock: number },
): Promise<StockRow> {
  const res = await client.query<StockRow>(
    `INSERT INTO inventory.stock (product_id, warehouse_id, quantity, safety_stock)
          VALUES ($1, $2, $3, $4)
       RETURNING ${STOCK_COLUMNS}`,
    [line.productId, line.warehouseId, line.quantity, line.safetyStock],
  );
  return res.rows[0]!;
}

// Verrou optimiste : l'UPDATE porte « AND version = $3 ». 0 ligne modifiée
// signifie que quelqu'un a écrit entre la lecture et l'écriture (-> 412).
export async function updateStockWithVersion(
  client: PoolClient,
  params: {
    productId: number;
    warehouseId: number;
    expectedVersion: number;
    quantity: number;
    safetyStock?: number;
  },
): Promise<StockRow | undefined> {
  const res = await client.query<StockRow>(
    `UPDATE inventory.stock
        SET quantity     = $4,
            safety_stock = COALESCE($5, safety_stock),
            version      = version + 1
      WHERE product_id = $1 AND warehouse_id = $2 AND version = $3
      RETURNING ${STOCK_COLUMNS}`,
    [
      params.productId,
      params.warehouseId,
      params.expectedVersion,
      params.quantity,
      params.safetyStock ?? null,
    ],
  );
  return res.rows[0];
}

export async function lockStockForProduct(
  client: PoolClient,
  productId: number,
): Promise<StockRow[]> {
  const res = await client.query<StockRow>(
    `SELECT ${STOCK_COLUMNS}
       FROM inventory.stock
      WHERE product_id = $1
      ORDER BY warehouse_id
      FOR UPDATE`,
    [productId],
  );
  return res.rows;
}

// RETURNING : l'appelant a besoin de l'état APRÈS le mouvement pour écrire
// l'événement `stock_changed` (quantity, reserved, available). Le relire par une
// seconde requête laisserait la place à un écart entre la ligne et l'événement.
export async function addReserved(
  client: PoolClient,
  productId: number,
  warehouseId: number,
  delta: number,
): Promise<StockRow> {
  const res = await client.query<StockRow>(
    `UPDATE inventory.stock
        SET reserved = reserved + $3, version = version + 1
      WHERE product_id = $1 AND warehouse_id = $2
      RETURNING ${STOCK_COLUMNS}`,
    [productId, warehouseId, delta],
  );
  return res.rows[0]!;
}

export async function consumeReserved(
  client: PoolClient,
  productId: number,
  warehouseId: number,
  quantity: number,
): Promise<StockRow> {
  const res = await client.query<StockRow>(
    `UPDATE inventory.stock
        SET quantity = quantity - $3, reserved = reserved - $3, version = version + 1
      WHERE product_id = $1 AND warehouse_id = $2
      RETURNING ${STOCK_COLUMNS}`,
    [productId, warehouseId, quantity],
  );
  return res.rows[0]!;
}

// stock_movements référence stock sans ON DELETE CASCADE, et svc_inventory n'a
// pas le droit de supprimer un mouvement : un produit qui a bougé ne peut plus
// voir sa ligne de stock supprimée.
export async function countMovements(productId: number): Promise<number> {
  const rows = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM inventory.stock_movements WHERE product_id = $1`,
    [productId],
  );
  return Number(rows[0]?.n ?? 0);
}

export async function deleteStockLines(client: PoolClient, productId: number): Promise<number> {
  const res = await client.query(`DELETE FROM inventory.stock WHERE product_id = $1`, [productId]);
  return res.rowCount ?? 0;
}

export async function insertMovement(
  client: PoolClient,
  movement: {
    productId: number;
    warehouseId: number;
    delta: number;
    reason: MovementReason;
    reference?: string | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO inventory.stock_movements (product_id, warehouse_id, delta, reason, reference)
          VALUES ($1, $2, $3, $4, $5)`,
    [
      movement.productId,
      movement.warehouseId,
      movement.delta,
      movement.reason,
      movement.reference ?? null,
    ],
  );
}
