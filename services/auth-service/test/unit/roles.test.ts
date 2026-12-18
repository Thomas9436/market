import { describe, expect, it } from "vitest";
import { computeRoles } from "../../src/services/user.service.js";

describe("computeRoles()", () => {
  it("ajoute sans créer de doublon", () => {
    expect(computeRoles(["analyst"], ["logistics", "analyst"], "add").sort()).toEqual([
      "analyst",
      "logistics",
    ]);
  });

  it("retire les rôles demandés", () => {
    expect(computeRoles(["analyst", "logistics"], ["logistics"], "remove")).toEqual(["analyst"]);
  });

  it("remplace l'ensemble des rôles", () => {
    expect(computeRoles(["analyst", "logistics"], ["admin"], "replace")).toEqual(["admin"]);
  });

  it("peut aboutir à aucun rôle (cas refusé plus haut par le service)", () => {
    expect(computeRoles(["analyst"], ["analyst"], "remove")).toEqual([]);
  });
});
