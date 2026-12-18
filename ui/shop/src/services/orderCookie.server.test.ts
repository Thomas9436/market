import { ajouterReference, lireReferences, MAX_REFS } from "./orderCookie.server";

// Ce cookie est ce qui empêche un visiteur de lire les commandes des autres :
// ses règles sont testées comme une règle de sécurité, pas comme un détail.
describe("cookie des commandes du navigateur", () => {
  it("ne lit rien sans cookie", () => {
    expect(lireReferences(undefined)).toEqual([]);
    expect(lireReferences("")).toEqual([]);
  });

  it("n'accepte que des références au format attendu", () => {
    expect(lireReferences("ORD-00010001, pas-une-ref ,ORD-00010002,ORD-1")).toEqual([
      "ORD-00010001",
      "ORD-00010002",
    ]);
  });

  it("met la dernière commande en tête et ne duplique pas", () => {
    const cookie = ajouterReference("ORD-00010001,ORD-00010002", "ORD-00010002");
    expect(cookie).toBe("ORD-00010002,ORD-00010001");
  });

  it("oublie les plus anciennes au-delà de la limite", () => {
    const anciennes = Array.from({ length: MAX_REFS }, (_, i) =>
      `ORD-${String(10_000_001 + i)}`,
    ).join(",");
    const cookie = ajouterReference(anciennes, "ORD-99999999");

    const refs = cookie.split(",");
    expect(refs).toHaveLength(MAX_REFS);
    expect(refs[0]).toBe("ORD-99999999");
    expect(refs).not.toContain(`ORD-${String(10_000_001 + MAX_REFS - 1)}`);
  });
});
