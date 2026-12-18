import { formatPriceCents } from "./price";

// Intl insère une espace insécable avant le symbole : on normalise pour
// comparer sans dépendre du caractère exact.
const normalise = (s: string): string => s.replace(/ | /g, " ");

describe("formatPriceCents", () => {
  it("formate des centimes en euros français", () => {
    expect(normalise(formatPriceCents(1995))).toBe("19,95 €");
  });

  it("garde les deux décimales d'un montant rond", () => {
    expect(normalise(formatPriceCents(2000))).toBe("20,00 €");
  });

  it("gère zéro et les gros montants", () => {
    expect(normalise(formatPriceCents(0))).toBe("0,00 €");
    expect(normalise(formatPriceCents(123456789))).toBe("1 234 567,89 €");
  });

  it("ne divise jamais un montant non fini", () => {
    expect(formatPriceCents(Number.NaN)).toBe("—");
  });
});
