import { describe, expect, it } from "vitest";
import { allocate } from "../../src/services/allocation.js";

describe("allocate()", () => {
  it("sert depuis l'entrepôt de la région de livraison, même s'il a moins de stock", () => {
    const { allocations, missing } = allocate(
      [
        { warehouseId: 1, available: 3 },
        { warehouseId: 4, available: 100 },
      ],
      2,
      [1],
    );
    expect(missing).toBe(0);
    expect(allocations).toEqual([{ warehouseId: 1, quantity: 2 }]);
  });

  it("complète avec les autres entrepôts quand la région ne suffit pas", () => {
    const { allocations, missing } = allocate(
      [
        { warehouseId: 1, available: 2 },
        { warehouseId: 4, available: 50 },
        { warehouseId: 5, available: 10 },
      ],
      7,
      [1],
    );
    expect(missing).toBe(0);
    expect(allocations).toEqual([
      { warehouseId: 1, quantity: 2 },
      { warehouseId: 4, quantity: 5 },
    ]);
  });

  it("sans région préférée, commence par l'entrepôt le plus garni", () => {
    const { allocations } = allocate(
      [
        { warehouseId: 1, available: 5 },
        { warehouseId: 2, available: 40 },
      ],
      4,
    );
    expect(allocations).toEqual([{ warehouseId: 2, quantity: 4 }]);
  });

  it("signale la quantité manquante sans rien allouer de plus que le disponible", () => {
    const { allocations, missing } = allocate([{ warehouseId: 1, available: 3 }], 10);
    expect(missing).toBe(7);
    expect(allocations).toEqual([{ warehouseId: 1, quantity: 3 }]);
  });

  it("ignore les entrepôts à 0 disponible", () => {
    const { allocations, missing } = allocate(
      [
        { warehouseId: 1, available: 0 },
        { warehouseId: 2, available: 1 },
      ],
      1,
    );
    expect(missing).toBe(0);
    expect(allocations).toEqual([{ warehouseId: 2, quantity: 1 }]);
  });

  it("est déterministe à disponibilité égale (même ordre d'un appel à l'autre)", () => {
    const candidates = [
      { warehouseId: 5, available: 10 },
      { warehouseId: 2, available: 10 },
      { warehouseId: 9, available: 10 },
    ];
    const first = allocate(candidates, 15);
    const second = allocate(candidates, 15);
    expect(first.allocations).toEqual(second.allocations);
    expect(first.allocations[0]?.warehouseId).toBe(2);
  });

  it("ne demande rien quand la quantité est nulle", () => {
    expect(allocate([{ warehouseId: 1, available: 5 }], 0)).toEqual({ allocations: [], missing: 0 });
  });
});
