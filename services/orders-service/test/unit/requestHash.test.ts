import { describe, expect, it } from "vitest";
import { requestHash } from "../../src/services/requestHash.js";

const base = {
  customerRef: "CUS-0000001",
  items: [
    { productId: 2, quantity: 1 },
    { productId: 1, quantity: 2 },
  ],
};

describe("requestHash()", () => {
  it("ignore l'ordre des lignes et des clés", () => {
    const inverse = {
      items: [
        { productId: 1, quantity: 2 },
        { productId: 2, quantity: 1 },
      ],
      customerRef: "CUS-0000001",
    };
    expect(requestHash(base)).toBe(requestHash(inverse as typeof base));
  });

  it("traite l'absence de champ optionnel comme sa valeur par défaut", () => {
    expect(requestHash(base)).toBe(requestHash({ ...base, channel: "WEB" }));
  });

  it("change si une quantité change", () => {
    const autre = { ...base, items: [{ productId: 1, quantity: 3 }] };
    expect(requestHash(base)).not.toBe(requestHash(autre));
  });

  it("change si le client change", () => {
    expect(requestHash(base)).not.toBe(requestHash({ ...base, customerRef: "CUS-0000002" }));
  });

  it("change si la région de livraison change", () => {
    expect(requestHash(base)).not.toBe(requestHash({ ...base, shippingRegion: "Bretagne" }));
  });
});
