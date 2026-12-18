import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { UserDto } from "../dto/auth.dto.js";
import type { RoleName, UserRow, UserWithRolesRow } from "../entities/auth.entity.js";

const USER_COLUMNS = `user_id, email::text AS email, full_name, password_hash, is_active,
                      failed_logins, locked_until, last_login_at, created_at`;

export function toUserDto(row: UserWithRolesRow): UserDto {
  return {
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name,
    roles: row.roles,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

export async function findByEmail(email: string): Promise<UserWithRolesRow | undefined> {
  const rows = await query<UserWithRolesRow>(
    `SELECT ${USER_COLUMNS},
            COALESCE(array_agg(r.name ORDER BY r.role_id)
                     FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
       FROM auth.users u
       LEFT JOIN auth.user_roles ur USING (user_id)
       LEFT JOIN auth.roles r USING (role_id)
      WHERE u.email = $1
      GROUP BY u.user_id`,
    [email],
  );
  return rows[0];
}

export async function findById(userId: string): Promise<UserWithRolesRow | undefined> {
  const rows = await query<UserWithRolesRow>(
    `SELECT ${USER_COLUMNS},
            COALESCE(array_agg(r.name ORDER BY r.role_id)
                     FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
       FROM auth.users u
       LEFT JOIN auth.user_roles ur USING (user_id)
       LEFT JOIN auth.roles r USING (role_id)
      WHERE u.user_id = $1
      GROUP BY u.user_id`,
    [userId],
  );
  return rows[0];
}

export async function registerFailedLogin(
  userId: string,
  maxFailed: number,
  lockoutMinutes: number,
): Promise<{ failedLogins: number; lockedUntil: Date | null }> {
  const rows = await query<{ failed_logins: number; locked_until: Date | null }>(
    `UPDATE auth.users
        SET failed_logins = failed_logins + 1,
            locked_until = CASE WHEN failed_logins + 1 >= $2
                                THEN now() + make_interval(mins => $3)
                                ELSE locked_until END
      WHERE user_id = $1
      RETURNING failed_logins, locked_until`,
    [userId, maxFailed, lockoutMinutes],
  );
  const row = rows[0]!;
  return { failedLogins: row.failed_logins, lockedUntil: row.locked_until };
}

export async function registerSuccessfulLogin(userId: string): Promise<void> {
  await query(
    `UPDATE auth.users
        SET failed_logins = 0, locked_until = NULL, last_login_at = now()
      WHERE user_id = $1`,
    [userId],
  );
}

export async function insertUser(
  client: PoolClient,
  user: { email: string; fullName: string; passwordHash: string },
): Promise<UserRow> {
  const res = await client.query<UserRow>(
    `INSERT INTO auth.users (email, full_name, password_hash)
          VALUES ($1, $2, $3)
       RETURNING ${USER_COLUMNS}`,
    [user.email, user.fullName, user.passwordHash],
  );
  return res.rows[0]!;
}

export async function roleIds(client: PoolClient, roles: readonly RoleName[]): Promise<Map<RoleName, number>> {
  const res = await client.query<{ role_id: number; name: RoleName }>(
    `SELECT role_id, name FROM auth.roles WHERE name = ANY($1::text[])`,
    [[...roles]],
  );
  return new Map(res.rows.map((r) => [r.name, r.role_id]));
}

export async function grantRoles(
  client: PoolClient,
  userId: string,
  ids: readonly number[],
  grantedBy: string | null,
): Promise<void> {
  if (ids.length === 0) return;
  await client.query(
    `INSERT INTO auth.user_roles (user_id, role_id, granted_by)
          SELECT $1, unnest($2::smallint[]), $3
     ON CONFLICT (user_id, role_id) DO NOTHING`,
    [userId, [...ids], grantedBy],
  );
}

export async function revokeRoles(client: PoolClient, userId: string, ids: readonly number[]): Promise<void> {
  if (ids.length === 0) return;
  await client.query(`DELETE FROM auth.user_roles WHERE user_id = $1 AND role_id = ANY($2::smallint[])`, [
    userId,
    [...ids],
  ]);
}

export async function revokeAllRoles(client: PoolClient, userId: string): Promise<void> {
  await client.query(`DELETE FROM auth.user_roles WHERE user_id = $1`, [userId]);
}

export async function lockUserRow(client: PoolClient, userId: string): Promise<boolean> {
  const res = await client.query(`SELECT 1 FROM auth.users WHERE user_id = $1 FOR UPDATE`, [userId]);
  return res.rowCount === 1;
}
