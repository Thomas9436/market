import { assertResolversMatchContract } from "../config/contract.js";
import { withRoleChecks } from "../security/requireRoles.js";
import { resolvers as raw } from "./product.resolvers.js";

// Chaque champ de Query/Mutation est enveloppé par son contrôle de rôle issu de
// la directive @requireRoles du contrat, puis on vérifie que contrat et
// résolveurs se correspondent exactement (sinon : refus de démarrer).
export function buildResolvers(): typeof raw {
  const resolvers = withRoleChecks(raw as unknown as Record<string, Record<string, unknown>>);
  assertResolversMatchContract(resolvers);
  return resolvers as unknown as typeof raw;
}
