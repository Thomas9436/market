import * as admin from "./admin.controller.js";
import * as auth from "./auth.controller.js";
import * as ops from "./ops.controller.js";

export const serviceHandlers = {
  login: auth.login,
  refreshToken: auth.refreshToken,
  logout: auth.logout,
  issueServiceToken: auth.issueServiceToken,
  getJwks: auth.getJwks,
  verifyToken: auth.verifyTokenRoute,
  getMe: auth.getMe,
  createUser: admin.createUser,
  grantRoles: admin.grantRoles,
  getHealth: ops.getHealth,
  getReady: ops.getReady,
};

export type ServiceHandlers = typeof serviceHandlers;
