import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadContract, openapiToFastifyPath, resetContractCache } from "../../src/config/contract.js";
import { assertHandlersMatchContract } from "../../src/app.js";
import { serviceHandlers } from "../../src/controllers/index.js";

const CONTRACT = new URL("../../../../contracts/openapi/stock.v1.yaml", import.meta.url).pathname;

describe("contrat stock.v1.yaml", () => {
  beforeAll(() => {
    process.env.PG_SVC_INVENTORY_PASSWORD ??= "test";
    process.env.AUTH_DISABLED ??= "true";
    resetContractCache();
  });

  it("se charge et décrit les 11 opérations attendues", () => {
    const { operations } = loadContract(CONTRACT);
    expect(operations).toHaveLength(11);
  });

  it("déclare les rôles de la matrice RBAC", () => {
    const { byOperationId } = loadContract(CONTRACT);
    expect(byOperationId.get("listWarehouses")?.requiredRoles).toEqual([
      "admin",
      "analyst",
      "logistics",
    ]);
    expect(byOperationId.get("createInventoryLine")?.requiredRoles).toEqual([
      "admin",
      "service_account",
    ]);
    expect(byOperationId.get("deleteInventoryLine")?.requiredRoles).toEqual([
      "admin",
      "service_account",
    ]);
    expect(byOperationId.get("createReservation")?.requiredRoles).toEqual([
      "admin",
      "service_account",
    ]);
    expect(byOperationId.get("consumeReservation")?.requiredRoles).toContain("logistics");
    expect(byOperationId.get("listWarehouses")?.requiredRoles).not.toContain("catalog_manager");
    expect(byOperationId.get("listWarehouses")?.requiredRoles).not.toContain("service_account");
  });

  it("marque /health et /ready comme publiques", () => {
    const { byOperationId } = loadContract(CONTRACT);
    expect(byOperationId.get("getHealth")?.isPublic).toBe(true);
    expect(byOperationId.get("getReady")?.isPublic).toBe(true);
  });

  it("n'a aucune opération protégée sans rôle connu", () => {
    const connus = ["admin", "catalog_manager", "analyst", "logistics", "service_account"];
    for (const op of loadContract(CONTRACT).operations) {
      for (const role of op.requiredRoles) expect(connus).toContain(role);
    }
  });

  it("convertit les chemins OpenAPI en chemins Fastify", () => {
    expect(openapiToFastifyPath("/v1/inventory/{productId}")).toBe("/v1/inventory/:productId");
    expect(openapiToFastifyPath("/v1/inventory/reservations/{orderId}/release")).toBe(
      "/v1/inventory/reservations/:orderId/release",
    );
  });

  it("a un contrôleur pour chaque opération, et réciproquement", () => {
    const { operations } = loadContract(CONTRACT);
    expect(() => assertHandlersMatchContract(operations.map((o) => o.operationId))).not.toThrow();
    expect(Object.keys(serviceHandlers)).toHaveLength(operations.length);
  });

  it("refuse une opération sans x-required-roles", () => {
    const file = join(tmpdir(), `market-contrat-sans-roles-${process.pid}.yaml`);
    writeFileSync(
      file,
      `openapi: 3.1.0
info: { title: t, version: 1.0.0 }
paths:
  /x:
    get:
      operationId: x
      responses: { "200": { description: ok } }
`,
    );
    expect(() => loadContract(file)).toThrow(/x-required-roles/);
  });

  it("refuse une route publique qui n'est pas explicite (security: [] absent)", () => {
    const file = join(tmpdir(), `market-contrat-public-implicite-${process.pid}.yaml`);
    writeFileSync(
      file,
      `openapi: 3.1.0
info: { title: t, version: 1.0.0 }
paths:
  /x:
    get:
      operationId: x
      x-required-roles: []
      responses: { "200": { description: ok } }
`,
    );
    expect(() => loadContract(file)).toThrow(/security: \[\]/);
  });

  it("refuse une opération sans operationId", () => {
    const file = join(tmpdir(), `market-contrat-sans-opid-${process.pid}.yaml`);
    writeFileSync(
      file,
      `openapi: 3.1.0
info: { title: t, version: 1.0.0 }
paths:
  /x:
    get:
      x-required-roles: [admin]
      responses: { "200": { description: ok } }
`,
    );
    expect(() => loadContract(file)).toThrow(/operationId/);
  });
});
