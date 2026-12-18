import { jwtVerify, type JWTPayload } from "jose";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { UnauthorizedError } from "../exceptions/errors.js";
import { publicKeyForVerification } from "./tokens.js";

export interface AuthContext {
  sub: string;
  roles: readonly string[];
  expiresAt: number;
}

export function extractBearer(header: string | undefined): string {
  if (!header) throw new UnauthorizedError("Jeton Bearer absent.");
  const [scheme, value] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !value) {
    throw new UnauthorizedError("En-tête Authorization mal formé (attendu : Bearer <jeton>).");
  }
  return value.trim();
}

// Ce service vérifie ses PROPRES jetons : il utilise directement sa clé
// publique, sans passer par la JWKS qu'il publie lui-même.
export async function verifyToken(token: string): Promise<AuthContext> {
  const e = env();
  let payload: JWTPayload;
  try {
    const result = await jwtVerify(token, await publicKeyForVerification(), {
      issuer: e.JWT_ISSUER,
      audience: e.JWT_AUDIENCE,
      algorithms: ["RS256"],
    });
    payload = result.payload;
  } catch (err) {
    logger().warn({ err: (err as Error).name }, "Jeton refusé");
    throw new UnauthorizedError("Jeton invalide ou expiré.");
  }
  if (!payload.sub) throw new UnauthorizedError("Jeton sans `sub`.");

  const rawRoles = (payload as { roles?: unknown }).roles;
  const roles = Array.isArray(rawRoles) ? rawRoles.filter((r): r is string => typeof r === "string") : [];
  if (roles.length === 0) throw new UnauthorizedError("Jeton sans rôle utilisable.");

  return { sub: payload.sub, roles, expiresAt: payload.exp ?? 0 };
}
