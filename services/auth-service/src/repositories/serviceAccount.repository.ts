import { query } from "../config/db.js";
import type { ServiceAccountRow } from "../entities/auth.entity.js";

export async function findActive(clientId: string): Promise<ServiceAccountRow | undefined> {
  const rows = await query<ServiceAccountRow>(
    `SELECT client_id, description, secret_hash, scopes, token_ttl_s, is_active
       FROM auth.service_accounts
      WHERE client_id = $1 AND is_active`,
    [clientId],
  );
  return rows[0];
}
