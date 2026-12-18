import {
  VISUAL_PALETTES,
  angleFor,
  hashString,
  monogramFor,
  paletteFor,
} from "./productVisual";

describe("productVisual", () => {
  it("donne toujours la même teinte pour une catégorie (pas d'erreur d'hydratation)", () => {
    expect(paletteFor("Audio")).toBe(paletteFor("Audio"));
    expect(paletteFor("Audio")).toBe(paletteFor("audio"));
  });

  it("distingue les catégories", () => {
    const noms = new Set(
      ["Audio", "Accessoires", "Téléphonie", "Maison", "Informatique"].map(
        (c) => paletteFor(c).name,
      ),
    );
    // Avec 8 palettes et 5 catégories, au moins 3 teintes différentes.
    expect(noms.size).toBeGreaterThanOrEqual(3);
  });

  it("distingue les sous-catégories d'une même catégorie", () => {
    // « Accessoires » pèse un tiers du catalogue : sans la sous-catégorie, la
    // première page de la vitrine était un seul aplat.
    const noms = new Set(
      ["Câble USB-C", "Coque de protection", "Chargeur rapide", "Batterie externe"].map(
        (sous) => paletteFor("Accessoires", sous).name,
      ),
    );
    expect(noms.size).toBeGreaterThanOrEqual(3);
  });

  it("retombe sur la catégorie quand la sous-catégorie manque", () => {
    expect(paletteFor("Audio", null)).toBe(paletteFor("Audio"));
    expect(paletteFor("Audio", "   ")).toBe(paletteFor("Audio"));
  });

  it("reste dans la palette validée, quelle que soit l'entrée", () => {
    for (const categorie of ["", "a", "catégorie très longue et inattendue", "123"]) {
      expect(VISUAL_PALETTES).toContain(paletteFor(categorie));
    }
  });

  it("n'utilise que des couleurs hexadécimales valides", () => {
    for (const p of VISUAL_PALETTES) {
      for (const couleur of [p.from, p.to, p.ink, p.fromDark, p.toDark, p.inkDark]) {
        expect(couleur).toMatch(/^#[0-9A-Fa-f]{6}$/);
      }
    }
  });

  it("fait varier l'angle par produit, sur 8 orientations", () => {
    expect(angleFor(1)).toBe(45);
    expect(angleFor(8)).toBe(0);
    const angles = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(angleFor));
    expect(angles.size).toBe(8);
    for (const a of angles) expect(a).toBeLessThan(360);
  });

  it("construit le monogramme de la marque", () => {
    expect(monogramFor("Aria")).toBe("A");
    expect(monogramFor("Aria Lab")).toBe("AL");
    expect(monogramFor("  nomad  ")).toBe("N");
  });

  it("se rabat proprement sur une marque vide", () => {
    expect(monogramFor("", "Casque")).toBe("C");
    expect(monogramFor("")).toBe("M");
  });

  it("hache de façon stable et positive", () => {
    expect(hashString("Audio")).toBe(hashString("Audio"));
    expect(hashString("Audio")).not.toBe(hashString("Maison"));
    expect(hashString("")).toBeGreaterThanOrEqual(0);
  });
});
