import type { RoleName } from "../entities/auth.entity.js";

export type DashboardTab = "overview" | "orders" | "catalog" | "logistics" | "observability";

export interface LoginDto {
  email: string;
  password: string;
}

export interface RefreshDto {
  refreshToken: string;
}

export interface UserPublicDto {
  sub: string;
  email: string;
  fullName: string;
  roles: RoleName[];
}

export interface TokenResponseDto {
  tokenType: "Bearer";
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
  user: UserPublicDto;
}

export interface ServiceTokenRequestDto {
  grantType: "client_credentials";
  clientId: string;
  clientSecret: string;
}

export interface ServiceTokenResponseDto {
  tokenType: "Bearer";
  accessToken: string;
  expiresIn: number;
  scopes: string[];
}

export interface MeDto {
  sub: string;
  email: string | null;
  fullName: string | null;
  roles: RoleName[];
  allowedTabs: DashboardTab[];
  tokenExpiresAt?: string;
}

export interface UserDto {
  userId: string;
  email: string;
  fullName: string;
  roles: RoleName[];
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface CreateUserDto {
  email: string;
  fullName: string;
  password: string;
  roles: RoleName[];
}

export interface GrantRolesDto {
  userId: string;
  mode?: "add" | "remove" | "replace";
  roles: RoleName[];
}

export interface JwksDto {
  keys: Record<string, unknown>[];
}
