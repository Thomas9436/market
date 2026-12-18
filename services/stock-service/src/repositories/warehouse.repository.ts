import { query } from "../config/db.js";
import type { WarehouseFillRow, WarehouseRow } from "../entities/inventory.entity.js";
import type { WarehouseFillDto } from "../dto/inventory.dto.js";

export async function findWarehouseFill(saturatedOnly: boolean): Promise<WarehouseFillDto[]> {
  const rows = await query<WarehouseFillRow>(
    `SELECT warehouse_id, code, name, city, region, capacity_units, alert_threshold_pct,
            units_in_stock, fill_rate_pct, status
       FROM inventory.v_warehouse_fill
      WHERE ($1::boolean IS NOT TRUE OR status = 'SATURATION_PROCHE')
      ORDER BY fill_rate_pct DESC, warehouse_id`,
    [saturatedOnly],
  );
  return rows.map(toWarehouseFillDto);
}

export function toWarehouseFillDto(row: WarehouseFillRow): WarehouseFillDto {
  return {
    warehouseId: row.warehouse_id,
    code: row.code,
    name: row.name,
    city: row.city,
    region: row.region,
    capacityUnits: row.capacity_units,
    alertThresholdPct: Number(row.alert_threshold_pct),
    unitsInStock: row.units_in_stock,
    fillRatePct: Number(row.fill_rate_pct),
    status: row.status,
  };
}

export async function warehouseExists(warehouseId: number): Promise<boolean> {
  const rows = await query<Pick<WarehouseRow, "warehouse_id">>(
    `SELECT warehouse_id FROM inventory.warehouses WHERE warehouse_id = $1 AND is_active`,
    [warehouseId],
  );
  return rows.length > 0;
}

export async function findWarehouseIdsByRegion(region: string): Promise<number[]> {
  const rows = await query<Pick<WarehouseRow, "warehouse_id">>(
    `SELECT warehouse_id FROM inventory.warehouses WHERE is_active AND region = $1 ORDER BY warehouse_id`,
    [region],
  );
  return rows.map((r) => r.warehouse_id);
}
