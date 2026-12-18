import { withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { authOutcomes } from "../config/metrics.js";
import type {
  LoginDto,
  MeDto,
  ServiceTokenRequestDto,
  ServiceTokenResponseDto,
  TokenResponseDto,
} from "../dto/auth.dto.js";
import type { RoleName, UserWithRolesRow } from "../entities/auth.entity.js";
import {
  InvalidCredentialsError,
  NotFoundError,
  TooManyAttemptsError,
  UnauthorizedError,
} from "../exceptions/errors.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import * as refreshTokens from "../repositories/refreshToken.repository.js";
import * as serviceAccounts from "../repositories/serviceAccount.repository.js";
import * as users from "../repositories/user.repository.js";
import { hashPassword, verifyPassword, wasteTimeLikeVerify } from "../security/password.js";
import { hashRefreshToken, newRefreshToken, signAccessToken } from "../security/tokens.js";
import { allowedTabs } from "./tabs.js";

// Compteur de tentatives pour les emails INCONNUS : sans lui, un attaquant
// verrait la différence entre « 5 essais sur un compte existant » (429) et
// « 5 essais sur un email inconnu » (401), ce qui révélerait les comptes.
const unknownEmailAttempts = new Map<string, { count: number; until: number }>();

function unknownEmailLockSeconds(email: string): number {
  const e = env();
  const entry = unknownEmailAttempts.get(email.toLowerCase());
  if (!entry) return 0;
  const remaining = Math.ceil((entry.until - Date.now()) / 1000);
  return entry.count >= e.MAX_FAILED_LOGINS && remaining > 0 ? remaining : 0;
}

function registerUnknownEmailAttempt(email: string): void {
  const e = env();
  const key = email.toLowerCase();
  const now = Date.now();
  const entry = unknownEmailAttempts.get(key);
  if (!entry || entry.until < now) {
    unknownEmailAttempts.set(key, { count: 1, until: now + e.LOCKOUT_MINUTES * 60_000 });
    return;
  }
  entry.count += 1;
}

export function resetUnknownEmailAttempts(): void {
  unknownEmailAttempts.clear();
}

function lockRemainingSeconds(lockedUntil: Date | null): number {
  if (!lockedUntil) return 0;
  const remaining = Math.ceil((lockedUntil.getTime() - Date.now()) / 1000);
  return remaining > 0 ? remaining : 0;
}

async function issueTokens(user: UserWithRolesRow): Promise<TokenResponseDto> {
  const e = env();
  const { token: accessToken, expiresIn } = await signAccessToken({
    sub: user.user_id,
    roles: user.roles,
    ttlSeconds: e.ACCESS_TOKEN_TTL_S,
  });
  const refresh = newRefreshToken();
  await withTransaction((client) =>
    refreshTokens.insert(client, {
      hash: refresh.hash,
      userId: user.user_id,
      ttlSeconds: e.REFRESH_TOKEN_TTL_S,
    }),
  );
  return {
    tokenType: "Bearer",
    accessToken,
    expiresIn,
    refreshToken: refresh.token,
    refreshExpiresIn: e.REFRESH_TOKEN_TTL_S,
    user: {
      sub: user.user_id,
      email: user.email,
      fullName: user.full_name,
      roles: user.roles,
    },
  };
}

export async function login(input: LoginDto): Promise<TokenResponseDto> {
  const e = env();
  const user = await users.findByEmail(input.email);

  if (!user) {
    const locked = unknownEmailLockSeconds(input.email);
    if (locked > 0) throw new TooManyAttemptsError(locked);
    registerUnknownEmailAttempt(input.email);
    // Même coût que la vérification réelle, pour ne pas répondre plus vite.
    await wasteTimeLikeVerify(input.password);
    authOutcomes.inc({ outcome: "unknown_email" });
    throw new InvalidCredentialsError();
  }

  const remaining = lockRemainingSeconds(user.locked_until);
  if (remaining > 0) {
    authOutcomes.inc({ outcome: "locked" });
    await writeAppLog({
      level: "WARN",
      event: "auth.login_locked",
      message: "Tentative de connexion sur un compte verrouillé.",
      userSub: user.user_id,
      httpMethod: "POST",
      httpPath: "/v1/auth/login",
      statusCode: 429,
      attributes: { remainingSeconds: remaining },
    });
    throw new TooManyAttemptsError(remaining);
  }

  const ok = await verifyPassword(input.password, user.password_hash);

  // Un compte désactivé est traité comme un mauvais mot de passe : son état ne
  // doit pas fuiter.
  if (!ok || !user.is_active) {
    const { failedLogins, lockedUntil } = await users.registerFailedLogin(
      user.user_id,
      e.MAX_FAILED_LOGINS,
      e.LOCKOUT_MINUTES,
    );
    const justLocked = lockRemainingSeconds(lockedUntil) > 0;
    authOutcomes.inc({ outcome: justLocked ? "locked" : "bad_password" });
    await writeAppLog({
      level: "WARN",
      event: justLocked ? "auth.account_locked" : "auth.login_failed",
      message: justLocked
        ? `Compte verrouillé après ${failedLogins} échecs.`
        : `Échec de connexion (${failedLogins}/${e.MAX_FAILED_LOGINS}).`,
      userSub: user.user_id,
      httpMethod: "POST",
      httpPath: "/v1/auth/login",
      statusCode: justLocked ? 429 : 401,
      attributes: { failedLogins, active: user.is_active },
    });
    if (justLocked) throw new TooManyAttemptsError(lockRemainingSeconds(lockedUntil));
    throw new InvalidCredentialsError();
  }

  await users.registerSuccessfulLogin(user.user_id);
  authOutcomes.inc({ outcome: "success" });
  await writeAppLog({
    level: "INFO",
    event: "auth.login",
    message: "Connexion réussie.",
    userSub: user.user_id,
    userRoles: user.roles,
    httpMethod: "POST",
    httpPath: "/v1/auth/login",
    statusCode: 200,
  });
  return issueTokens(user);
}

export async function refresh(refreshToken: string): Promise<TokenResponseDto> {
  const hash = hashRefreshToken(refreshToken);
  const row = await refreshTokens.findValid(hash);

  if (!row) {
    // Jeton inconnu, expiré, ou DÉJÀ consommé. Dans ce dernier cas, quelqu'un
    // rejoue un jeton : on coupe toutes les sessions du compte concerné.
    if (await refreshTokens.exists(hash)) {
      const revoked = await withTransaction(async (client) => {
        const { rows } = await client.query<{ user_id: string }>(
          `SELECT user_id FROM auth.refresh_tokens WHERE token_hash = $1`,
          [hash],
        );
        const userId = rows[0]?.user_id;
        return userId ? refreshTokens.revokeAllForUser(client, userId) : 0;
      });
      await writeAppLog({
        level: "ERROR",
        event: "auth.refresh_reuse",
        message: `Refresh token déjà consommé rejoué : ${revoked} session(s) révoquée(s).`,
        httpMethod: "POST",
        httpPath: "/v1/auth/refresh",
        statusCode: 401,
      });
    }
    authOutcomes.inc({ outcome: "refresh_rejected" });
    throw new UnauthorizedError("Refresh token inconnu, expiré ou révoqué.");
  }

  const user = await users.findById(row.user_id);
  if (!user || !user.is_active) throw new UnauthorizedError("Compte indisponible.");

  await withTransaction((client) => refreshTokens.revoke(client, hash));
  authOutcomes.inc({ outcome: "refresh" });
  return issueTokens(user);
}

// Idempotent, et ne révèle pas si le jeton existait.
export async function logout(refreshToken: string): Promise<void> {
  const hash = hashRefreshToken(refreshToken);
  await withTransaction((client) => refreshTokens.revoke(client, hash));
  authOutcomes.inc({ outcome: "logout" });
}

export async function issueServiceToken(
  input: ServiceTokenRequestDto,
): Promise<ServiceTokenResponseDto> {
  const account = await serviceAccounts.findActive(input.clientId);
  if (!account) {
    await wasteTimeLikeVerify(input.clientSecret);
    authOutcomes.inc({ outcome: "service_unknown" });
    throw new UnauthorizedError("Compte technique inconnu ou désactivé.");
  }
  if (!(await verifyPassword(input.clientSecret, account.secret_hash))) {
    authOutcomes.inc({ outcome: "service_bad_secret" });
    await writeAppLog({
      level: "WARN",
      event: "auth.service_token_denied",
      message: "Secret de compte technique invalide.",
      userSub: account.client_id,
      httpMethod: "POST",
      httpPath: "/v1/auth/token",
      statusCode: 401,
    });
    throw new UnauthorizedError("Compte technique inconnu ou désactivé.");
  }

  const { token, expiresIn } = await signAccessToken({
    sub: account.client_id,
    roles: ["service_account"],
    ttlSeconds: account.token_ttl_s,
    scopes: account.scopes,
  });
  authOutcomes.inc({ outcome: "service_token" });
  return { tokenType: "Bearer", accessToken: token, expiresIn, scopes: account.scopes };
}

// auth.users.user_id est un UUID : un `sub` qui n'en est pas un désigne un
// compte technique (`svc-orders`). Interroger la table avec cette valeur
// provoquerait une erreur SQL de conversion.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function me(sub: string, roles: readonly RoleName[], expiresAt: number): Promise<MeDto> {
  const user = UUID_RE.test(sub) ? await users.findById(sub) : undefined;
  // Un compte technique n'existe pas dans auth.users : on répond avec ce que
  // porte le jeton, et aucun onglet.
  if (!user) {
    return {
      sub,
      email: null,
      fullName: null,
      roles: [...roles],
      allowedTabs: allowedTabs(roles),
      ...(expiresAt ? { tokenExpiresAt: new Date(expiresAt * 1000).toISOString() } : {}),
    };
  }
  return {
    sub: user.user_id,
    email: user.email,
    fullName: user.full_name,
    roles: user.roles,
    allowedTabs: allowedTabs(user.roles),
    ...(expiresAt ? { tokenExpiresAt: new Date(expiresAt * 1000).toISOString() } : {}),
  };
}

export async function hashForNewUser(password: string): Promise<string> {
  return hashPassword(password);
}

export function assertUserExists(user: UserWithRolesRow | undefined, userId: string): UserWithRolesRow {
  if (!user) throw new NotFoundError(`Utilisateur ${userId} inconnu.`);
  return user;
}
