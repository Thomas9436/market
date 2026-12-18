import * as ops from "./ops.controller.js";
import * as order from "./order.controller.js";

export const serviceHandlers = {
  createOrder: order.createOrder,
  listOrders: order.listOrders,
  getOrder: order.getOrder,
  getHealth: ops.getHealth,
  getReady: ops.getReady,
};

export type ServiceHandlers = typeof serviceHandlers;
