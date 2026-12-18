import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContract, resetContractCache } from "../../src/config/contract.js";

const here = dirname(fileURLToPath(import.meta.url));
const CONTRACT = join(here, "../../../../contracts/graphql/catalog.graphql");

function sdlFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "catalog-contract-"));
  const path = join(dir, "schema.graphql");
  writeFileSync(path, content, "utf8");
  return path;
}

const PREAMBLE = `
directive @requireRoles(roles: [Role!]!) on FIELD_DEFINITION
enum Role { admin catalog_manager analyst logistics service_account }
type Product { productId: ID! }
`;

beforeEach(() => resetContractCache());

describe("loadContract() sur le vrai contrat", () => {
  it("charge les droits de chaque query et mutation", () => {
    const loaded = loadContract(CONTRACT);
    const noms = loaded.fields.map((f) => `${f.type}.${f.name}`);
    expect(noms).toContain("query.products");
    expect(noms).toContain("query.searchProducts");
    expect(noms).toContain("mutation.createProduct");
    expect(noms).toContain("mutation.deleteProduct");
  });

  it("réserve les mutations à admin et catalog_manager, la suppression à admin", () => {
    const loaded = loadContract(CONTRACT);
    expect(loaded.byField.get("mutation.createProduct")?.requiredRoles).toEqual([
      "admin",
      "catalog_manager",
    ]);
    expect(loaded.byField.get("mutation.archiveProduct")?.requiredRoles).toEqual([
      "admin",
      "catalog_manager",
    ]);
    expect(loaded.byField.get("mutation.deleteProduct")?.requiredRoles).toEqual(["admin"]);
  });

  it("ouvre la lecture à tous les rôles connectés, jamais en anonyme", () => {
    const loaded = loadContract(CONTRACT);
    for (const field of ["query.product", "query.products", "query.searchProducts"]) {
      const spec = loaded.byField.get(field);
      expect(spec?.isPublic, field).toBe(false);
      expect(spec?.requiredRoles, field).toContain("analyst");
      expect(spec?.requiredRoles, field).toContain("service_account");
    }
  });

  it("ne rend publique que la sonde health", () => {
    const publiques = loadContract(CONTRACT)
      .fields.filter((f) => f.isPublic)
      .map((f) => f.name);
    expect(publiques).toEqual(["health"]);
  });
});

describe("loadContract() refuse un contrat incomplet", () => {
  it("échoue si une query n'a pas @requireRoles", () => {
    const path = sdlFile(`${PREAMBLE}
      type Query {
        product(productId: ID!): Product @requireRoles(roles: [admin])
        secret: Product
      }
    `);
    expect(() => loadContract(path)).toThrow(/secret.*@requireRoles/s);
  });

  it("échoue si une mutation n'a pas @requireRoles", () => {
    const path = sdlFile(`${PREAMBLE}
      type Query { health: Product @requireRoles(roles: []) }
      type Mutation { deleteProduct(productId: ID!): Product }
    `);
    expect(() => loadContract(path)).toThrow(/deleteProduct/);
  });

  it("échoue sur un rôle qui n'existe pas", () => {
    const path = sdlFile(`${PREAMBLE}
      type Query { product(productId: ID!): Product @requireRoles(roles: [admin]) }
    `);
    const bad = path.replace("schema.graphql", "bad.graphql");
    writeFileSync(
      bad,
      `${PREAMBLE}
      type Query { product(productId: ID!): Product @requireRoles(roles: [superadmin]) }
    `,
      "utf8",
    );
    expect(() => loadContract(bad)).toThrow(/superadmin|inconnu/i);
  });
});
