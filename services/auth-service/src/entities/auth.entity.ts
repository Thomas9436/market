export type RoleName = "admin" | "catalog_manager" | "analyst" | "logistics" | "service_account";

export interface UserRow {
  user_id: string;
  email: string;
  full_name: string;
  password_hash: string;
  is_active: boolean;
  failed_logins: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
}

export interface UserWithRolesRow extends UserRow {
  roles: RoleName[];
}

export interface ServiceAccountRow {
  client_id: string;
  description: string;
  secret_hash: string;
  scopes: string[];
  token_ttl_s: number;
  is_active: boolean;
}

export interface RefreshTokenRow {
  token_hash: string;
  user_id: string;
  issued_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
}
