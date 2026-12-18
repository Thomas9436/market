import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { exportJWK, importPKCS8, importSPKI, SignJWT } from "jose";
import { env } from "../config/env.js";
import type { RoleName } from "../entities/auth.entity.js";

type PrivateKey = Awaited<ReturnType<typeof importPKCS8>>;
type PublicKey = Awaited<ReturnType<typeof importSPKI>>;

let privateKey: Promise<PrivateKey> | undefined;
let publicKey: Promise<PublicKey> | undefined;

function readPem(inline: string | undefined, path: string): string {
  if (inline && inline.includes("-----BEGIN")) return inline;
  return readFileSync(path, "utf8");
}

function getPrivateKey(): Promise<PrivateKey> {
  const e = env();
  privateKey ??= importPKCS8(readPem(e.JWT_PRIVATE_KEY, e.JWT_PRIVATE_KEY_PATH), "RS256");
  return privateKey;
}

function getPublicKey(): Promise<PublicKey> {
  const e = env();
  publicKey ??= importSPKI(readPem(e.JWT_PUBLIC_KEY, e.JWT_PUBLIC_KEY_PATH), "RS256");
  return publicKey;
}

export function publicKeyForVerification(): Promise<PublicKey> {
  return getPublicKey();
}

export function resetKeyCache(): void {
  privateKey = undefined;
  publicKey = undefined;
}

// Le jeton ne contient que sub, roles et les champs standard : pas d'email, pas
// de nom, rien qui devienne obsolète ou sensible une fois le jeton émis.
export async function signAccessToken(params: {
  sub: string;
  roles: readonly RoleName[] | readonly string[];
  ttlSeconds: number;
  scopes?: readonly string[];
}): Promise<{ token: string; expiresIn: number }> {
  const e = env();
  const now = Math.floor(Date.now() / 1000);
  const payload: Record<string, unknown> = { roles: [...params.roles] };
  if (params.scopes?.length) payload.scopes = [...params.scopes];

  const token = await new SignJWT(payload)
    .setProtectedHeader({ alg: "RS256", kid: e.JWT_KEY_ID, typ: "JWT" })
    .setSubject(params.sub)
    .setIssuer(e.JWT_ISSUER)
    .setAudience(e.JWT_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + params.ttlSeconds)
    .setJti(randomBytes(16).toString("hex"))
    .sign(await getPrivateKey());

  return { token, expiresIn: params.ttlSeconds };
}

export async function publicJwks(): Promise<{ keys: Record<string, unknown>[] }> {
  const jwk = await exportJWK(await getPublicKey());
  return {
    keys: [{ ...jwk, kid: env().JWT_KEY_ID, use: "sig", alg: "RS256" }],
  };
}

// Le refresh token est un secret opaque : la base n'en stocke que le SHA-256,
// donc une fuite de la table ne permet pas de s'en servir.
export function newRefreshToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("hex");
  return { token, hash: hashRefreshToken(token) };
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
