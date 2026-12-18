import { parse } from "graphql";
import { describe, expect, it } from "vitest";
import { documentDepth } from "../../src/exceptions/handler.js";

describe("documentDepth()", () => {
  it("compte la profondeur d'une requête simple", () => {
    expect(documentDepth(parse("{ categories { category total } }"))).toBe(2);
  });

  it("compte la profondeur d'une requête imbriquée", () => {
    const doc = parse(`{
      searchProducts(text: "samsung") {
        items { rating { average } }
      }
    }`);
    expect(documentDepth(doc)).toBe(4);
  });

  it("traverse les fragments en ligne", () => {
    const doc = parse(`{
      product(productId: 1) {
        ... on Product { rating { count } }
      }
    }`);
    expect(documentDepth(doc)).toBe(4);
  });
});
