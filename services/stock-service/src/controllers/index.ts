import * as inventory from "./inventory.controller.js";
import * as ops from "./ops.controller.js";
import * as reservation from "./reservation.controller.js";
import * as warehouse from "./warehouse.controller.js";

export const serviceHandlers = {
  listWarehouses: warehouse.listWarehouses,
  getInventory: inventory.getInventory,
  listLowStock: inventory.listLowStock,
  createInventoryLine: inventory.createInventoryLine,
  updateInventory: inventory.updateInventory,
  deleteInventoryLine: inventory.deleteInventoryLine,
  createReservation: reservation.createReservation,
  releaseReservation: reservation.releaseReservation,
  consumeReservation: reservation.consumeReservation,
  getHealth: ops.getHealth,
  getReady: ops.getReady,
};

export type ServiceHandlers = typeof serviceHandlers;
