import * as ops from "./ops.controller.js";
import * as payment from "./payment.controller.js";

// Un operationId du contrat = une clé de cet objet. Le démarrage échoue si l'un
// manque ou si une clé n'existe pas dans le contrat (voir app.ts).
export const serviceHandlers = {
  createPayment: payment.createPayment,
  getPayment: payment.getPayment,
  listPayments: payment.listPayments,
  refundPayment: payment.refundPayment,
  getHealth: ops.getHealth,
  getReady: ops.getReady,
};

export type ServiceHandlers = typeof serviceHandlers;
