import { describe, expect, it } from "vitest";
import { allowedTabs } from "../../src/services/tabs.js";

describe("allowedTabs()", () => {
  it("donne tous les onglets à admin", () => {
    expect(allowedTabs(["admin"])).toEqual([
      "overview",
      "orders",
      "catalog",
      "logistics",
      "observability",
    ]);
  });

  it("limite catalog_manager à la vue d'ensemble et au catalogue", () => {
    expect(allowedTabs(["catalog_manager"])).toEqual(["overview", "catalog"]);
  });

  it("ne donne aucun onglet à un compte technique", () => {
    expect(allowedTabs(["service_account"])).toEqual([]);
  });

  it("réserve l'observabilité à admin", () => {
    for (const role of ["analyst", "logistics", "catalog_manager"] as const) {
      expect(allowedTabs([role])).not.toContain("observability");
    }
  });

  it("fait l'union des rôles, sans doublon et dans l'ordre d'affichage", () => {
    expect(allowedTabs(["logistics", "catalog_manager"])).toEqual([
      "overview",
      "orders",
      "catalog",
      "logistics",
    ]);
  });

  it("ne donne rien sans rôle", () => {
    expect(allowedTabs([])).toEqual([]);
  });
});
