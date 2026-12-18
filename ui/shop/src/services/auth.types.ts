// Formes échangées avec `auth-service`, telles que le contrat les décrit
// (contracts/openapi/auth.v1.yaml). Rien n'est inventé ici.

/** Les cinq rôles du projet. Il n'existe AUCUN rôle « client » (ADR-009). */
export type RoleName =
  | "admin"
  | "catalog_manager"
  | "analyst"
  | "logistics"
  | "service_account";

/** Les cinq onglets du dashboard, nommés par le serveur. */
export type TabName = "overview" | "orders" | "catalog" | "logistics" | "observability";

export interface UserPublic {
  sub: string;
  email?: string | null;
  fullName?: string | null;
  roles: RoleName[];
}

export interface TokenResponse {
  tokenType: "Bearer";
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
  user: UserPublic;
}

/**
 * Profil courant. `allowedTabs` est calculé par le SERVEUR d'après la matrice
 * RBAC : masquer un onglet est du confort, le contrôle reste le 403 rendu par
 * le service appelé.
 */
export interface Me {
  sub: string;
  email?: string | null;
  fullName?: string | null;
  roles: RoleName[];
  allowedTabs: TabName[];
  tokenExpiresAt?: string;
}
