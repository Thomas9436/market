import type { FastifyInstance, FastifyRequest } from "fastify";
import { contract, type OperationSpec } from "../config/contract.js";
import { env } from "../config/env.js";
import { ForbiddenError, UnauthorizedError } from "../exceptions/errors.js";
import { extractBearer, verifyToken, type AuthContext } from "./jwt.js";

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export function findOperation(request: FastifyRequest): OperationSpec | undefined {
  const url = request.routeOptions?.url;
  if (!url) return undefined;
  return contract().byRoute.get(`${request.method.toUpperCase()} ${url}`);
}

// Les droits viennent de l'extension x-required-roles du contrat, jamais d'une
// liste recopiée ici : changer un droit = changer le contrat.
export function registerAuthorization(app: FastifyInstance): void {
  const operations = contract().operations;
  app.log.info(
    {
      protegees: operations.filter((o) => !o.isPublic).length,
      publiques: operations.filter((o) => o.isPublic).length,
    },
    "Droits chargés depuis le contrat (x-required-roles)",
  );

  // `preValidation` et non `preHandler` : le contrôle de rôle doit passer
  // AVANT la validation du corps par le contrat. Sinon un appelant sans
  // droit reçoit un 400 détaillant le schéma attendu au lieu d'un 403 —
  // il apprend la forme d'une route qu'il n'a pas le droit d'appeler.
  app.addHook("preValidation", async (request) => {
    const operation = findOperation(request);

    if (!operation) return;
    if (operation.isPublic) return;

    if (env().AUTH_DISABLED) {
      request.auth = { sub: "dev-local", roles: ["admin"], expiresAt: 0 };
      request.log.warn({ route: operation.fastifyPath }, "AUTH_DISABLED : contrôle de rôle contourné");
      return;
    }

    const token = extractBearer(request.headers.authorization);
    const auth = await verifyToken(token);
    request.auth = auth;

    const allowed = auth.roles.some((role) => operation.requiredRoles.includes(role));
    if (!allowed) {
      throw new ForbiddenError(operation.requiredRoles);
    }
  });
}

export function requireRole(auth: AuthContext | undefined, roles: readonly string[]): void {
  if (!auth) throw new UnauthorizedError();
  if (!auth.roles.some((r) => roles.includes(r))) throw new ForbiddenError(roles);
}
