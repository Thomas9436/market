import { describe, expect, it } from "vitest";
import { riskScore } from "../../src/services/risk.js";

describe("riskScore()", () => {
  it("est déterministe : mêmes entrées, même score", () => {
    expect(riskScore(10042, 4990, "CARD")).toBe(riskScore(10042, 4990, "CARD"));
  });

  it("reste dans [0, 1]", () => {
    for (const amount of [1, 999, 4990, 20000, 250000, 10_000_000]) {
      const score = riskScore(1, amount, "CARD");
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    }
  });

  it("monte avec le montant, toutes choses égales", () => {
    const petit = riskScore(7, 1000, "CARD");
    const gros = riskScore(7, 500_000, "CARD");
    expect(gros).toBeGreaterThan(petit);
  });

  it("distingue le moyen de paiement", () => {
    expect(riskScore(7, 4990, "CARD")).not.toBe(riskScore(7, 4990, "GIFT_CARD"));
  });
});
