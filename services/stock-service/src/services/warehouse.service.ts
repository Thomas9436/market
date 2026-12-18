import type { WarehouseFillDto } from "../dto/inventory.dto.js";
import { findWarehouseFill } from "../repositories/warehouse.repository.js";

export async function listWarehouses(saturatedOnly = false): Promise<WarehouseFillDto[]> {
  return findWarehouseFill(saturatedOnly);
}
