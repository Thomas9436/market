import type { PoolClient } from "pg";
import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { reservationOutcomes } from "../config/metrics.js";
import type { CreateReservationDto, ReservationSetDto } from "../dto/inventory.dto.js";
import type { ReservationRow, ReservationStatus } from "../entities/inventory.entity.js";
import { ConflictError, InsufficientStockError, NotFoundError } from "../exceptions/errors.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import {
  findByOrder,
  insertReservation,
  lockByOrder,
  toReservationDto,
  updateStatus,
} from "../repositories/reservation.repository.js";
import {
  addReserved,
  consumeReserved,
  insertMovement,
  lockStockForProduct,
} from "../repositories/stock.repository.js";
import { findWarehouseIdsByRegion } from "../repositories/warehouse.repository.js";
import { allocate, type Candidate } from "./allocation.js";
import { recordStockChanged } from "./stockEvents.js";

function toSet(orderId: number, rows: readonly ReservationRow[]): ReservationSetDto {
  const first = rows[0];
  const status: ReservationStatus = rows.some((r) => r.status === "RESERVED")
    ? "RESERVED"
    : (first?.status ?? "RELEASED");
  const expiresAt = status === "RESERVED" && first ? first.expires_at.toISOString() : null;
  return { orderId, status, expiresAt, reservations: rows.map(toReservationDto) };
}

export async function reserve(
  input: CreateReservationDto,
): Promise<{ set: ReservationSetDto; replayed: boolean }> {
  const already = await findByOrder(input.orderId);
  if (already.length > 0) {
    reservationOutcomes.inc({ outcome: "replayed" });
    return { set: toSet(input.orderId, already), replayed: true };
  }

  const preferred = input.preferredRegion
    ? await findWarehouseIdsByRegion(input.preferredRegion)
    : [];

  const result = await withTransaction(async (client) => {
    const created: ReservationRow[] = [];
    const shortages: { productId: number; requested: number; available: number }[] = [];

    // Produits triés : deux commandes concurrentes prennent les verrous dans le
    // même ordre, donc pas d'interblocage.
    const items = [...input.items].sort((a, b) => a.productId - b.productId);

    for (const item of items) {
      const lines = await lockStockForProduct(client, item.productId);
      if (lines.length === 0) {
        throw new NotFoundError(`Produit ${item.productId} inconnu du stock : commande impossible.`);
      }
      const candidates: Candidate[] = lines.map((l) => ({
        warehouseId: l.warehouse_id,
        available: l.available,
      }));
      const { allocations, missing } = allocate(candidates, item.quantity, preferred);
      if (missing > 0) {
        shortages.push({
          productId: item.productId,
          requested: item.quantity,
          available: item.quantity - missing,
        });
        continue;
      }
      for (const a of allocations) {
        const row = await insertReservation(client, {
          orderId: input.orderId,
          productId: item.productId,
          warehouseId: a.warehouseId,
          quantity: a.quantity,
          ttlMinutes: env().RESERVATION_TTL_MINUTES,
        });
        if (!row) {
          // Insertion concurrente : la contrainte UNIQUE a joué, le rejeu lira
          // l'état existant.
          continue;
        }
        const stock = await addReserved(client, item.productId, a.warehouseId, a.quantity);
        // quantityDelta = 0 : réserver ne sort rien de l'entrepôt, cela rend
        // seulement la marchandise indisponible pour une autre commande.
        await recordStockChanged(client, {
          row: stock,
          movementType: "RESERVE",
          quantityDelta: 0,
          orderId: input.orderId,
        });
        created.push(row);
      }
    }

    if (shortages.length > 0) {
      // ROLLBACK : aucune ligne n'est réservée, pas même celles qui auraient pu l'être.
      throw new InsufficientStockError(shortages);
    }
    return created;
  });

  if (result.length === 0) {
    const rows = await findByOrder(input.orderId);
    reservationOutcomes.inc({ outcome: "replayed" });
    return { set: toSet(input.orderId, rows), replayed: true };
  }

  reservationOutcomes.inc({ outcome: "reserved" });
  await writeAppLog({
    level: "INFO",
    event: "stock.reserved",
    message: `Stock réservé pour la commande ${input.orderId} (${result.length} ligne(s)).`,
    attributes: { orderId: input.orderId, lines: result.length },
  });
  return { set: toSet(input.orderId, result), replayed: false };
}

export async function release(orderId: number, reason?: string): Promise<ReservationSetDto> {
  const rows = await withTransaction(async (client) => {
    const current = await lockByOrder(client, orderId);
    if (current.length === 0) {
      throw new NotFoundError(`Aucune réservation pour la commande ${orderId}.`);
    }
    if (current.some((r) => r.status === "CONSUMED")) {
      throw new ConflictError(
        `La commande ${orderId} a déjà été expédiée (réservations consommées) : impossible de rendre le stock.`,
        { type: "https://market.local/problems/already-consumed", title: "Déjà consommé" },
      );
    }
    const toRelease = current.filter((r) => r.status === "RESERVED");
    for (const r of toRelease) {
      const stock = await addReserved(client, r.product_id, r.warehouse_id, -r.quantity);
      await updateStatus(client, r.reservation_id, "RELEASED");
      // Aucun mouvement de stock : rendre une réservation ne déplace rien
      // physiquement, et la base exige delta <> 0. L'événement, lui, part :
      // `available` remonte, et c'est ce que surveille l'alerte de rupture.
      await recordStockChanged(client, {
        row: stock,
        movementType: "RELEASE",
        quantityDelta: 0,
        orderId,
      });
    }
    return lockByOrder(client, orderId);
  });

  reservationOutcomes.inc({ outcome: "released" });
  await writeAppLog({
    level: "INFO",
    event: "stock.released",
    message: `Stock rendu pour la commande ${orderId}${reason ? ` (${reason})` : ""}.`,
    attributes: { orderId, reason: reason ?? null },
  });
  return toSet(orderId, rows);
}

export async function consume(orderId: number): Promise<ReservationSetDto> {
  const rows = await withTransaction(async (client: PoolClient) => {
    const current = await lockByOrder(client, orderId);
    if (current.length === 0) {
      throw new NotFoundError(`Aucune réservation pour la commande ${orderId}.`);
    }
    if (current.some((r) => r.status === "RELEASED")) {
      throw new ConflictError(
        `La commande ${orderId} a été annulée (stock rendu) : impossible de l'expédier.`,
        { type: "https://market.local/problems/already-released", title: "Déjà rendu" },
      );
    }
    for (const r of current.filter((x) => x.status === "RESERVED")) {
      const stock = await consumeReserved(client, r.product_id, r.warehouse_id, r.quantity);
      await updateStatus(client, r.reservation_id, "CONSUMED");
      await insertMovement(client, {
        productId: r.product_id,
        warehouseId: r.warehouse_id,
        delta: -r.quantity,
        reason: "SALE",
        reference: `order:${orderId}`,
      });
      await recordStockChanged(client, {
        row: stock,
        movementType: "CONSUME",
        quantityDelta: -r.quantity,
        orderId,
      });
    }
    return lockByOrder(client, orderId);
  });

  reservationOutcomes.inc({ outcome: "consumed" });
  await writeAppLog({
    level: "INFO",
    event: "stock.consumed",
    message: `Réservations consommées (expédition) pour la commande ${orderId}.`,
    attributes: { orderId },
  });
  return toSet(orderId, rows);
}

export async function getByOrder(orderId: number): Promise<ReservationSetDto> {
  const rows = await findByOrder(orderId);
  if (rows.length === 0) throw new NotFoundError(`Aucune réservation pour la commande ${orderId}.`);
  return toSet(orderId, rows);
}
