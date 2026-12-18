import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { RefreshTokenRow } from "../entities/auth.entity.js";

export async function insert(
  client: PoolClient,
  token: { hash: string; userId: string; ttlSeconds: number },
): Promise<void> {
  await client.query(
    `INSERT INTO auth.refresh_tokens (token_hash, user_id, expires_at)
          VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [token.hash, token.userId, token.ttlSeconds],
  );
}

export async function findValid(hash: string): Promise<RefreshTokenRow | undefined> {
  const rows = await query<RefreshTokenRow>(
    `SELECT token_hash, user_id, issued_at, expires_at, revoked_at
       FROM auth.refresh_tokens
      WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [hash],
  );
  return rows[0];
}

export async function exists(hash: string): Promise<boolean> {
  const rows = await query<{ one: number }>(
    `SELECT 1 AS one FROM auth.refresh_tokens WHERE token_hash = $1`,
    [hash],
  );
  return rows.length > 0;
}

// La rotation consomme l'ancien jeton : renvoie false s'il était déjà révoqué,
// ce qui signale une réutilisation (jeton volé ou rejoué).
export async function revoke(client: PoolClient, hash: string): Promise<boolean> {
  const res = await client.query(
    `UPDATE auth.refresh_tokens SET revoked_at = now()
      WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hash],
  );
  return (res.rowCount ?? 0) > 0;
}

// Réutilisation détectée : on révoque TOUTES les sessions de l'utilisateur.
export async function revokeAllForUser(client: PoolClient, userId: string): Promise<number> {
  const res = await client.query(
    `UPDATE auth.refresh_tokens SET revoked_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
  return res.rowCount ?? 0;
}
