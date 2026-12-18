import type { FastifyReply, FastifyRequest } from "fastify";
import type { CreateUserDto, GrantRolesDto } from "../dto/auth.dto.js";
import * as userService from "../services/user.service.js";

export async function createUser(
  request: FastifyRequest<{ Body: CreateUserDto }>,
  reply: FastifyReply,
): Promise<void> {
  const user = await userService.createUser(request.body, request.auth?.sub);
  reply.header("Location", `/v1/admin/users/${user.userId}`);
  await reply.code(201).send(user);
}

export async function grantRoles(
  request: FastifyRequest<{ Body: GrantRolesDto }>,
  reply: FastifyReply,
): Promise<void> {
  await reply.code(200).send(await userService.grantRoles(request.body, request.auth?.sub));
}
