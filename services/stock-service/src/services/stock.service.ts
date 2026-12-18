import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import type {
  CreateInventoryLineDto,
  ProductInventoryDto,
  StockLineDto,
  UpdateInventoryDto,
} from "../dto/inventory.dto.js";
import {
  ConflictError,
  NotFoundError,
  VersionConflictError,
} from "../exceptions/errors.js";
import { StockInUseError } from "../exceptions/errors.js";
import {
  addReserved as _unusedAddReserved,
  countMovements,
  deleteStockLines,
  findAvailability,
  findLowStock,
  findStockByProduct,
  findStockLine,
  insertMovement,
  insertStockLine,
  toStockLineDto,
  updateStockWithVersion,
} from "../repositories/stock.repository.js";
import { countAnyByProduct, countActiveByProduct } from "../repositories/reservation.repository.js";
import { warehouseExists } from "../repositories/warehouse.repository.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import { recordStockChanged, toMovementType } from "./stockEvents.js";

void _unusedAddReserved;

export async function getProductInventory(productId: number): Promise<ProductInventoryDto> {
  const [lines, totals] = await Promise.all([findStockByProduct(productId), findAvailability(productId)]);
  if (lines.length === 0 || !totals) {
    throw new NotFoundError(`Aucune ligne de stock pour ${productId}.`);
  }
  return {
    productId,
    quantity: totals.quantity,
    reserved: totals.reserved,
    available: totals.available,
    safetyStock: totals.safety_stock,
    lowSomewhere: totals.low_somewhere,
    warehouses: lines.map((row) => {
      const { productId: _ignored, ...rest } = toStockLineDto(row);
      return rest;
    }),
  };
}

export async function listLowStock(limit: number, warehouseId?: number): Promise<StockLineDto[]> {
  const rows = await findLowStock(limit, warehouseId);
  return rows.map(toStockLineDto);
}

export async function createInventoryLine(
  input: CreateInventoryLineDto,
): Promise<{ line: StockLineDto; created: boolean }> {
  const safetyStock = input.safetyStock ?? 10;

  const existing = await findStockLine(input.productId, input.warehouseId);
  if (existing) {
    const identical = existing.quantity === input.quantity && existing.safety_stock === safetyStock;
    if (identical) return { line: toStockLineDto(existing), created: false };
    throw new ConflictError(
      `La ligne de stock ${input.productId}/${input.warehouseId} existe déjà avec d'autres valeurs ` +
        `(quantité ${existing.quantity}, stock de sécurité ${existing.safety_stock}).`,
      { type: "https://market.local/problems/already-exists", title: "Ligne déjà existante" },
    );
  }

  if (!(await warehouseExists(input.warehouseId))) {
    throw new NotFoundError(`Entrepôt ${input.warehouseId} inconnu ou inactif.`);
  }

  const line = await withTransaction(async (client) => {
    const row = await insertStockLine(client, {
      productId: input.productId,
      warehouseId: input.warehouseId,
      quantity: input.quantity,
      safetyStock,
    });
    if (input.quantity > 0) {
      await insertMovement(client, {
        productId: input.productId,
        warehouseId: input.warehouseId,
        delta: input.quantity,
        reason: "INITIAL_LOAD",
        reference: "stock.create",
      });
    }
    // Événement publié même pour une ligne créée vide : le produit devient
    // suivi dans cet entrepôt avec 0 disponible, ce qui intéresse l'alerte de
    // rupture. La table des mouvements, elle, exige delta <> 0.
    await recordStockChanged(client, {
      row,
      movementType: "RESTOCK",
      quantityDelta: input.quantity,
    });
    return toStockLineDto(row);
  });

  await writeAppLog({
    level: "INFO",
    event: "stock.line_created",
    message: `Ligne de stock créée pour ${input.productId} (entrepôt ${input.warehouseId}).`,
    attributes: { productId: input.productId, warehouseId: input.warehouseId, quantity: input.quantity },
  });
  return { line, created: true };
}

export async function adjustInventory(
  productId: number,
  expectedVersion: number,
  input: UpdateInventoryDto,
): Promise<StockLineDto> {
  const current = await findStockLine(productId, input.warehouseId);
  if (!current) {
    throw new NotFoundError(
      `Aucune ligne de stock pour ${productId} dans l'entrepôt ${input.warehouseId}.`,
    );
  }
  if (current.version !== expectedVersion) {
    throw new VersionConflictError(expectedVersion, current.version);
  }
  if (input.quantity < current.reserved) {
    throw new ConflictError(
      `Quantité ${input.quantity} inférieure au stock déjà réservé (${current.reserved}) : ` +
        "libérez d'abord les réservations.",
      { type: "https://market.local/problems/reserved-exceeds-quantity", title: "Quantité trop basse" },
    );
  }

  const delta = input.quantity - current.quantity;
  if (delta === 0 && (input.safetyStock === undefined || input.safetyStock === current.safety_stock)) {
    throw new ConflictError("Aucun changement demandé (même quantité, même stock de sécurité).", {
      type: "https://market.local/problems/no-op",
      title: "Modification vide",
    });
  }

  const updated = await withTransaction(async (client) => {
    const row = await updateStockWithVersion(client, {
      productId,
      warehouseId: input.warehouseId,
      expectedVersion,
      quantity: input.quantity,
      safetyStock: input.safetyStock,
    });
    if (!row) throw new VersionConflictError(expectedVersion, expectedVersion + 1);
    if (delta !== 0) {
      await insertMovement(client, {
        productId,
        warehouseId: input.warehouseId,
        delta,
        reason: input.reason ?? "ADJUSTMENT",
        reference: input.reference ?? null,
      });
      await recordStockChanged(client, {
        row,
        movementType: toMovementType(input.reason ?? "ADJUSTMENT"),
        quantityDelta: delta,
      });
    }
    // Pas d'événement quand seul le stock de sécurité change : aucune quantité
    // n'a bougé, et le seuil est renvoyé par l'API du Stock, pas par le flux.
    return toStockLineDto(row);
  });

  await writeAppLog({
    level: "INFO",
    event: "stock.adjusted",
    message: `Stock de ${productId} ajusté de ${delta >= 0 ? "+" : ""}${delta} (entrepôt ${input.warehouseId}).`,
    attributes: {
      productId,
      warehouseId: input.warehouseId,
      delta,
      reason: input.reason ?? "ADJUSTMENT",
      reference: input.reference ?? null,
    },
  });
  return updated;
}

export async function deleteInventory(productId: number): Promise<void> {
  const lines = await findStockByProduct(productId);
  if (lines.length === 0) throw new NotFoundError(`Aucune ligne de stock pour ${productId}.`);

  const active = await countActiveByProduct(productId);
  if (active > 0) throw new StockInUseError(productId, active);

  const everUsed = await countAnyByProduct(productId);
  if (everUsed > 0) {
    throw new ConflictError(
      `${productId} a déjà été commandé (${everUsed} réservation(s) dans l'historique) : ` +
        "suppression refusée, archivez le produit.",
      { type: "https://market.local/problems/stock-in-use", title: "Produit encore utilisé" },
    );
  }
  const reserved = lines.reduce((sum, l) => sum + l.reserved, 0);
  if (reserved > 0) throw new StockInUseError(productId, reserved);

  const movements = await countMovements(productId);
  if (movements > 0) {
    throw new ConflictError(
      `${productId} a un historique de ${movements} mouvement(s) de stock : suppression refusée, ` +
        "archivez le produit (status = inactive). L'historique n'est jamais effacé.",
      {
        type: "https://market.local/problems/stock-has-history",
        title: "Historique de stock existant",
        extensions: { productId, movements },
      },
    );
  }

  await withTransaction(async (client) => {
    await deleteStockLines(client, productId);
  });

  await writeAppLog({
    level: "WARN",
    event: "stock.lines_deleted",
    message: `Lignes de stock supprimées pour ${productId} (produit jamais commandé).`,
    attributes: { productId, lines: lines.length },
  });
}

export function reservationTtlMinutes(): number {
  return env().RESERVATION_TTL_MINUTES;
}
