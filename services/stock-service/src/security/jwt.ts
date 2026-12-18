import { readFileSync } from "node:fs";
import { createRemoteJWKSet, importSPKI, jwtVerify, type JWTPayload } from "jose";

type PublicKey = Awaited<ReturnType<typeof importSPKI>>;
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { UnauthorizedError } from "../exceptions/errors.js";

export interface AuthContext {
  sub: string;
  roles: readonly string[];
  expiresAt: number;
}

type Verifier = (token: string) => Promise<JWTPayload>;

let verifier: Verifier | undefined;

function buildVerifier(): Verifier {
  const e = env();
  const options = { issuer: e.JWT_ISSUER, audience: e.JWT_AUDIENCE, algorithms: ["RS256"] };

  if (e.JWKS_URL) {
    const jwks = createRemoteJWKSet(new URL(e.JWKS_URL), {
      cacheMaxAge: 10 * 60 * 1000,
      timeoutDuration: 3_000,
    });
    logger().info({ jwksUrl: e.JWKS_URL }, "Vérification des jetons via JWKS");
    return async (token) => (await jwtVerify(token, jwks, options)).payload;
  }

  const pem = e.JWT_PUBLIC_KEY ?? readFileSync(e.JWT_PUBLIC_KEY_PATH as string, "utf8");
  let keyPromise: Promise<PublicKey> | undefined;
  logger().warn("Vérification des jetons via une clé publique locale (pas de JWKS)");
  return async (token) => {
    keyPromise ??= importSPKI(pem, "RS256");
    return (await jwtVerify(token, await keyPromise, options)).payload;
  };
}

export function resetVerifier(): void {
  verifier = undefined;
}

export function extractBearer(header: string | undefined): string {
  if (!header) throw new UnauthorizedError("Jeton Bearer absent.");
  const [scheme, value] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !value) {
    throw new UnauthorizedError("En-tête Authorization mal formé (attendu : Bearer <jeton>).");
  }
  return value.trim();
}

// Les en-têtes X-Auth-* posés par la gateway ne sont pas pris pour argent
// comptant : la signature est revérifiée ici, car le service est joignable
// directement sur le réseau Docker.
export async function verifyToken(token: string): Promise<AuthContext> {
  verifier ??= buildVerifier();
  let payload: JWTPayload;
  try {
    payload = await verifier(token);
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
