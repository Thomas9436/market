import {
  aujourdHui,
  formatAnciennete,
  formatDateHeure,
  formatNombre,
  formatPourcent,
  niveauFraicheur,
} from "./dashboard";

describe("formatNombre", () => {
  it("écrit un tiret plutôt qu'un zéro quand la mesure manque", () => {
    // Un « 0 » inventé se lit comme une mesure : c'est le piège que tout le
    // dashboard essaie d'éviter.
    expect(formatNombre(null)).toBe("—");
    expect(formatNombre(undefined)).toBe("—");
    expect(formatNombre(Number.NaN)).toBe("—");
    expect(formatNombre(0)).toBe("0");
  });

  it("sépare les milliers", () => {
    expect(formatNombre(120000).replace(/\s| /g, " ")).toBe("120 000");
  });
});

describe("formatPourcent", () => {
  it("garde une décimale et ne fabrique pas de 0 %", () => {
    expect(formatPourcent(91.53)).toBe("91,5 %");
    expect(formatPourcent(null)).toBe("—");
  });
});

describe("formatDateHeure", () => {
  it("refuse proprement une date illisible", () => {
    expect(formatDateHeure("pas-une-date")).toBe("—");
    expect(formatDateHeure(null)).toBe("—");
  });
});

describe("formatAnciennete", () => {
  const minutesAvant = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

  it("dit l'âge du chiffre en clair", () => {
    expect(formatAnciennete(minutesAvant(0))).toBe("à l'instant");
    expect(formatAnciennete(minutesAvant(12))).toBe("il y a 12 min");
    expect(formatAnciennete(minutesAvant(180))).toBe("il y a 3 h");
    expect(formatAnciennete(minutesAvant(60 * 48))).toBe("il y a 2 j");
  });

  it("ne prétend pas connaître une fraîcheur absente", () => {
    expect(formatAnciennete(undefined)).toBe("fraîcheur inconnue");
  });
});

describe("niveauFraicheur", () => {
  const minutesAvant = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

  it("reste verte dans le délai attendu", () => {
    expect(niveauFraicheur(minutesAvant(30), 60)).toBe("ok");
  });

  it("passe à l'orange après le seuil, au rouge bien après", () => {
    // C'est tout l'objet de cette fonction : un relevé de la veille affiché
    // avec une pastille verte fait croire à des chiffres écrits en dur.
    expect(niveauFraicheur(minutesAvant(120), 60)).toBe("alerte");
    expect(niveauFraicheur(minutesAvant(60 * 48), 24 * 60)).toBe("alerte");
    expect(niveauFraicheur(minutesAvant(60 * 24 * 5), 24 * 60)).toBe("critique");
  });

  it("dit « inconnu » plutôt que « ok » quand l'horodatage manque", () => {
    expect(niveauFraicheur(undefined, 60)).toBe("inconnu");
    expect(niveauFraicheur("pas-une-date", 60)).toBe("inconnu");
  });
});

describe("aujourdHui", () => {
  it("rend une date comparable à celle des relevés (YYYY-MM-DD)", () => {
    expect(aujourdHui()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Et c'est bien la date LOCALE : un relevé publié à 23 h à Paris ne doit
    // pas être dit « de demain » parce que l'UTC a changé de jour.
    const local = new Date();
    expect(aujourdHui()).toBe(
      `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(
        local.getDate(),
      ).padStart(2, "0")}`,
    );
  });
});
