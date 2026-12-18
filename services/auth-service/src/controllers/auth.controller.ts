import type { FastifyReply, FastifyRequest } from "fastify";
import type { LoginDto, RefreshDto, ServiceTokenRequestDto } from "../dto/auth.dto.js";
import type { RoleName } from "../entities/auth.entity.js";
import { UnauthorizedError } from "../exceptions/errors.js";
import * as authService from "../services/auth.service.js";
import { extractBearer, verifyToken } from "../security/jwt.js";
import { publicJwks } from "../security/tokens.js";

export async function login(
  request: FastifyRequest<{ Body: LoginDto }>,
  reply: FastifyReply,
): Promise<void> {
  await reply.code(200).send(await authService.login(request.body));
}

export async function refreshToken(
  request: FastifyRequest<{ Body: RefreshDto }>,
  reply: FastifyReply,
): Promise<void> {
  await reply.code(200).send(await authService.refresh(request.body.refreshToken));
}

export async function logout(
  request: FastifyRequest<{ Body: RefreshDto }>,
  reply: FastifyReply,
): Promise<void> {
  await authService.logout(request.body.refreshToken);
  await reply.code(204).send();
}

export async function issueServiceToken(
  request: FastifyRequest<{ Body: ServiceTokenRequestDto }>,
  reply: FastifyReply,
): Promise<void> {
  await reply.code(200).send(await authService.issueServiceToken(request.body));
}

export async function getJwks(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
  // Les autres services la lisent au démarrage puis périodiquement.
  reply.header("Cache-Control", "public, max-age=600");
  await reply.code(200).send(await publicJwks());
}

// Appelée par Traefik (ForwardAuth) avant de router : vérification
// cryptographique seule, aucune lecture en base, car elle est sur le chemin de
// chaque requête.
export async function verifyTokenRoute(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const token = extractBearer(request.headers.authorization);
  const auth = await verifyToken(token);
  reply.header("X-Auth-Sub", auth.sub);
  reply.header("X-Auth-Roles", auth.roles.join(","));
  await reply.code(200).send({ sub: auth.sub, roles: auth.roles, exp: auth.expiresAt });
}

export async function getMe(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!request.auth) throw new UnauthorizedError();
  const { sub, roles, expiresAt } = request.auth;
  await reply.code(200).send(await authService.me(sub, roles as RoleName[], expiresAt));
}
