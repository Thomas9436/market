import { readFileSync } from "node:fs";
import {
  buildSchema,
  Kind,
  type GraphQLSchema,
  type FieldDefinitionNode,
  type GraphQLField,
} from "graphql";
import { env } from "./env.js";

export type OperationType = "query" | "mutation";

export interface FieldSpec {
  name: string;
  type: OperationType;
  requiredRoles: readonly string[];
  isPublic: boolean;
}

export interface LoadedContract {
  schema: GraphQLSchema;
  sdl: string;
  fields: readonly FieldSpec[];
  byField: ReadonlyMap<string, FieldSpec>;
}

const DIRECTIVE = "requireRoles";

function rolesFromAst(node: FieldDefinitionNode | undefined | null): readonly string[] | undefined {
  const directive = node?.directives?.find((d) => d.name.value === DIRECTIVE);
  if (!directive) return undefined;
  const arg = directive.arguments?.find((a) => a.name.value === "roles");
  if (!arg || arg.value.kind !== Kind.LIST) return undefined;
  return arg.value.values.map((v) => (v.kind === Kind.ENUM ? v.value : String(v)));
}

let cached: LoadedContract | undefined;

// Un champ sans @requireRoles empêche le démarrage : mieux qu'une query
// servie sans contrôle de rôle parce qu'on a oublié de l'annoter.
export function loadContract(path = env().GRAPHQL_SCHEMA): LoadedContract {
  const sdl = readFileSync(path, "utf8");
  const schema = buildSchema(sdl, { assumeValidSDL: false });

  const roleEnum = schema.getType("Role");
  const knownRoles = new Set(
    roleEnum && "getValues" in roleEnum ? roleEnum.getValues().map((v) => v.name) : [],
  );

  const fields: FieldSpec[] = [];
  const collect = (
    type: OperationType,
    map: Record<string, GraphQLField<unknown, unknown>> | undefined,
  ): void => {
    for (const [name, field] of Object.entries(map ?? {})) {
      const roles = rolesFromAst(field.astNode);
      if (roles === undefined) {
        throw new Error(
          `Contrat ${path} : le champ ${type} « ${name} » n'a pas de directive @${DIRECTIVE}(roles: [...]). ` +
            "Chaque query et chaque mutation doit déclarer ses rôles (tableau vide = champ public).",
        );
      }
      const inconnus = roles.filter((r) => !knownRoles.has(r));
      if (inconnus.length > 0) {
        throw new Error(
          `Contrat ${path} : rôle(s) inconnu(s) ${inconnus.join(", ")} sur ${type} « ${name} » ` +
            `(rôles valides : ${[...knownRoles].join(", ")}).`,
        );
      }
      fields.push({ name, type, requiredRoles: roles, isPublic: roles.length === 0 });
    }
  };

  collect("query", schema.getQueryType()?.getFields());
  collect("mutation", schema.getMutationType()?.getFields());

  if (fields.length === 0) {
    throw new Error(`Contrat ${path} : aucune query ni mutation trouvée.`);
  }

  const loaded: LoadedContract = {
    schema,
    sdl,
    fields,
    byField: new Map(fields.map((f) => [`${f.type}.${f.name}`, f])),
  };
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

// Pendant du contrôle fait côté REST (assertHandlersMatchContract) : un champ du
// contrat sans résolveur renverrait null au lieu d'échouer au démarrage.
export function assertResolversMatchContract(
  resolvers: Record<string, Record<string, unknown>>,
): void {
  const problems: string[] = [];
  for (const type of ["query", "mutation"] as const) {
    const key = type === "query" ? "Query" : "Mutation";
    const implemented = new Set(Object.keys(resolvers[key] ?? {}));
    const declared = new Set(contract().fields.filter((f) => f.type === type).map((f) => f.name));

    const missing = [...declared].filter((n) => !implemented.has(n));
    const extra = [...implemented].filter((n) => !declared.has(n));
    if (missing.length > 0) problems.push(`${key} du contrat sans résolveur : ${missing.join(", ")}`);
    if (extra.length > 0) problems.push(`résolveur(s) ${key} absent(s) du contrat : ${extra.join(", ")}`);
  }
  if (problems.length > 0) {
    throw new Error(`Contrat et résolveurs désynchronisés — ${problems.join(" ; ")}`);
  }
}
