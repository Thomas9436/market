// Pendant GraphQL de requireRole() des services REST : les droits viennent de la
// directive @requireRoles du contrat, jamais d'une liste recopiée ici.
// Le contrôle est fait PAR CHAMP (query et mutation), comme l'exige le sujet.
import { contract, type OperationType } from "../config/contract.js";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { ForbiddenError, UnauthorizedError } from "../exceptions/errors.js";
import { extractBearer, verifyToken, type AuthContext } from "./jwt.js";

export interface GraphQLContext {
  // En-tête brut : la vérification n'a lieu que si le champ demandé n'est pas
  // public (une sonde publique ne doit pas exiger de jeton).
  authorization?: string;
  auth?: AuthContext;
  traceId: string;
  // Rempli par le contrôle d'accès, lu par le journal (ops.app_logs).
  denied?: { status: 401 | 403; field: string; requiredRoles: readonly string[] };
}

export function createContext(authorization: string | undefined, traceId: string): GraphQLContext {
  return { ...(authorization ? { authorization } : {}), traceId };
}

async function authenticate(ctx: GraphQLContext): Promise<AuthContext> {
  if (ctx.auth) return ctx.auth;
  if (env().AUTH_DISABLED) {
    logger().warn("AUTH_DISABLED : contrôle de rôle contourné (interdit en production)");
    ctx.auth = { sub: "dev-local", roles: ["admin"], expiresAt: 0 };
    return ctx.auth;
  }
  const token = extractBearer(ctx.authorization);
  ctx.auth = await verifyToken(token);
  return ctx.auth;
}

export async function guard(
  type: OperationType,
  field: string,
  ctx: GraphQLContext,
): Promise<void> {
  const spec = contract().byField.get(`${type}.${field}`);
  if (!spec) {
    // Impossible en pratique : assertResolversMatchContract() l'aurait vu au
    // démarrage. On refuse par défaut plutôt que d'autoriser un champ inconnu.
    throw new ForbiddenError([], field);
  }
  if (spec.isPublic) return;

  try {
    const auth = await authenticate(ctx);
    if (!auth.roles.some((role) => spec.requiredRoles.includes(role))) {
      ctx.denied = { status: 403, field, requiredRoles: spec.requiredRoles };
      throw new ForbiddenError(spec.requiredRoles, field);
    }
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      ctx.denied = { status: 401, field, requiredRoles: spec.requiredRoles };
    }
    throw err;
  }
}

// Enveloppe chaque résolveur de Query et Mutation avec son contrôle de rôle :
// aucun résolveur ne peut être branché sans passer par le contrat.
export function withRoleChecks<T extends Record<string, Record<string, unknown>>>(resolvers: T): T {
  for (const [typeName, type] of [
    ["Query", "query"],
    ["Mutation", "mutation"],
  ] as const) {
    const map = resolvers[typeName] as Record<string, unknown> | undefined;
    if (!map) continue;
    for (const [field, resolver] of Object.entries(map)) {
      if (typeof resolver !== "function") continue;
      const original = resolver as (...args: unknown[]) => unknown;
      map[field] = async (parent: unknown, args: unknown, ctx: GraphQLContext, info: unknown) => {
        await guard(type, field, ctx);
        return original(parent, args, ctx, info);
      };
    }
  }
  return resolvers;
}

export function requireRoles(ctx: GraphQLContext, roles: readonly string[], field: string): void {
  if (!ctx.auth) throw new UnauthorizedError();
  if (!ctx.auth.roles.some((r) => roles.includes(r))) throw new ForbiddenError(roles, field);
}
