import { withTransaction } from "../config/db.js";
import type { CreateUserDto, GrantRolesDto, UserDto } from "../dto/auth.dto.js";
import type { RoleName } from "../entities/auth.entity.js";
import { ConflictError, NotFoundError } from "../exceptions/errors.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import * as users from "../repositories/user.repository.js";
import { hashPassword } from "../security/password.js";

export async function createUser(input: CreateUserDto, actor: string | undefined): Promise<UserDto> {
  if (await users.findByEmail(input.email)) {
    throw new ConflictError(`Un utilisateur existe déjà avec l'email fourni.`, {
      type: "https://market.local/problems/already-exists",
      title: "Utilisateur déjà existant",
    });
  }
  const passwordHash = await hashPassword(input.password);

  const created = await withTransaction(async (client) => {
    const row = await users.insertUser(client, {
      email: input.email,
      fullName: input.fullName,
      passwordHash,
    });
    const ids = await users.roleIds(client, input.roles);
    const missing = input.roles.filter((r) => !ids.has(r));
    if (missing.length > 0) throw new NotFoundError(`Rôle(s) inconnu(s) : ${missing.join(", ")}.`);
    await users.grantRoles(client, row.user_id, [...ids.values()], actor ?? null);
    return row;
  });

  await writeAppLog({
    level: "WARN",
    event: "admin.user_created",
    message: `Utilisateur créé avec les rôles ${input.roles.join(", ")}.`,
    userSub: actor,
    httpMethod: "POST",
    httpPath: "/v1/admin/users",
    statusCode: 201,
    // Jamais l'email en clair dans les logs : seul l'identifiant technique.
    attributes: { createdUserId: created.user_id, roles: input.roles },
  });

  const withRoles = await users.findById(created.user_id);
  return users.toUserDto(withRoles!);
}

export async function grantRoles(input: GrantRolesDto, actor: string | undefined): Promise<UserDto> {
  const mode = input.mode ?? "add";
  const before = await users.findById(input.userId);
  if (!before) throw new NotFoundError(`Utilisateur ${input.userId} inconnu.`);

  await withTransaction(async (client) => {
    await users.lockUserRow(client, input.userId);
    const ids = await users.roleIds(client, input.roles);
    const missing = input.roles.filter((r) => !ids.has(r));
    if (missing.length > 0) throw new NotFoundError(`Rôle(s) inconnu(s) : ${missing.join(", ")}.`);

    const resulting = computeRoles(before.roles, input.roles, mode);
    if (resulting.length === 0) {
      throw new ConflictError("L'opération laisserait l'utilisateur sans aucun rôle.", {
        type: "https://market.local/problems/no-role-left",
        title: "Aucun rôle restant",
      });
    }

    if (mode === "add") await users.grantRoles(client, input.userId, [...ids.values()], actor ?? null);
    else if (mode === "remove") await users.revokeRoles(client, input.userId, [...ids.values()]);
    else {
      await users.revokeAllRoles(client, input.userId);
      await users.grantRoles(client, input.userId, [...ids.values()], actor ?? null);
    }
  });

  await writeAppLog({
    level: "WARN",
    event: "admin.roles_changed",
    message: `Rôles modifiés (${mode}) : ${input.roles.join(", ")}.`,
    userSub: actor,
    httpMethod: "POST",
    httpPath: "/v1/admin/roles",
    statusCode: 200,
    attributes: { targetUserId: input.userId, mode, roles: input.roles },
  });

  const after = await users.findById(input.userId);
  return users.toUserDto(after!);
}

export function computeRoles(
  current: readonly RoleName[],
  requested: readonly RoleName[],
  mode: "add" | "remove" | "replace",
): RoleName[] {
  if (mode === "replace") return [...new Set(requested)];
  if (mode === "add") return [...new Set([...current, ...requested])];
  return current.filter((r) => !requested.includes(r));
}
