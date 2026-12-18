import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { env } from "./env.js";

export interface OperationSpec {
  operationId: string;
  method: string;
  openapiPath: string;
  fastifyPath: string;
  requiredRoles: readonly string[];
  isPublic: boolean;
}

export interface LoadedContract {
  spec: Record<string, unknown>;
  operations: readonly OperationSpec[];
  byRoute: ReadonlyMap<string, OperationSpec>;
  byOperationId: ReadonlyMap<string, OperationSpec>;
}

const METHODS = ["get", "put", "post", "delete", "patch", "head", "options"] as const;

export function openapiToFastifyPath(p: string): string {
  return p.replace(/\{([^}]+)\}/g, ":$1");
}

let cached: LoadedContract | undefined;

// Un contrat incomplet (opération sans x-required-roles, route publique non
// explicite) empêche le démarrage : mieux qu'une API qui répond sans contrôle.
export function loadContract(path = env().OPENAPI_CONTRACT): LoadedContract {
  const raw = readFileSync(path, "utf8");
  const spec = parse(raw) as Record<string, unknown>;
  const paths = (spec.paths ?? {}) as Record<string, Record<string, any>>;

  const operations: OperationSpec[] = [];
  for (const [openapiPath, item] of Object.entries(paths)) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const roles: unknown = op["x-required-roles"];
      if (!Array.isArray(roles)) {
        throw new Error(
          `Contrat ${path} : ${method.toUpperCase()} ${openapiPath} n'a pas d'extension x-required-roles. ` +
            "Chaque opération doit déclarer ses rôles (tableau vide = route publique).",
        );
      }
      const securityEmpty = Array.isArray(op.security) && op.security.length === 0;
      if (roles.length === 0 && !securityEmpty) {
        throw new Error(
          `Contrat ${path} : ${method.toUpperCase()} ${openapiPath} est public (x-required-roles: []) ` +
            "mais ne déclare pas « security: [] ». Refus de démarrer : une route publique doit être explicite.",
        );
      }
      if (!op.operationId) {
        throw new Error(`Contrat ${path} : ${method.toUpperCase()} ${openapiPath} sans operationId.`);
      }
      operations.push({
        operationId: String(op.operationId),
        method: method.toUpperCase(),
        openapiPath,
        fastifyPath: openapiToFastifyPath(openapiPath),
        requiredRoles: roles.map(String),
        isPublic: roles.length === 0,
      });
    }
  }

  const byRoute = new Map(operations.map((o) => [`${o.method} ${o.fastifyPath}`, o]));
  const byOperationId = new Map(operations.map((o) => [o.operationId, o]));
  const loaded: LoadedContract = { spec, operations, byRoute, byOperationId };
  cached = loaded;
  return loaded;
}

export function contract(): LoadedContract {
  if (!cached) return loadContract();
  return cached;
}

export function resetContractCache(): void {
  cached = undefined;
}
