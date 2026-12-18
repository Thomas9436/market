/**
 * Dessins de produits, par sous-catégorie.
 *
 * Le catalogue généré n'a aucune photo, et il n'est pas question d'aller en
 * chercher sur Internet : la plateforme tourne en local, et une image
 * téléchargée serait un fichier de plus dont personne ne connaît la licence.
 * Chaque sous-catégorie a donc son **dessin au trait**, en SVG, écrit ici.
 *
 * Trois règles qui font que la grille ressemble à une direction artistique et
 * non à des pictogrammes posés au hasard :
 *  - un seul trait, une seule couleur (l'encre de la palette) : les 288 fiches
 *    se ressemblent ;
 *  - le même repère pour tous (24 × 24, marge de 2) : les objets ont la même
 *    taille apparente d'une vignette à l'autre ;
 *  - une sous-catégorie inconnue ne casse rien, elle retombe sur le
 *    monogramme de la marque.
 */
export interface Glyphe {
  /** Tracés en `stroke` (contour), dans un repère 24 × 24. */
  readonly traits: readonly string[];
  /** Cercles pleins éventuels : objectif d'appareil photo, bouton… */
  readonly points?: readonly { cx: number; cy: number; r: number }[];
}

const GLYPHES: Record<string, Glyphe> = {
  // ------------------------------------------------------------ Accessoires
  "câble usb-c": {
    traits: [
      "M4 6.5h3.4a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1Z",
      "M8.4 8.5h2.1",
      "M10.5 8.5c4.6 0 4.6 7 9.2 7",
      "M19.7 13.2h.6a1.3 1.3 0 0 1 1.3 1.3v1.4a1.3 1.3 0 0 1-1.3 1.3h-.6a1.3 1.3 0 0 1-1.3-1.3v-1.4a1.3 1.3 0 0 1 1.3-1.3Z",
    ],
  },
  "chargeur rapide": {
    traits: [
      "M6.5 4.5h11a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 14.5V6a1.5 1.5 0 0 1 1.5-1.5Z",
      "M9.5 16v3.5",
      "M14.5 16v3.5",
      "M12.6 7.2 10.6 10.4h2.8l-2 3.2",
    ],
  },
  "batterie externe": {
    traits: [
      "M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5Z",
      "M8.6 6.6h6.8",
      "M8.6 9.2h4.2",
      "M12.8 12.2 10.8 15.6h2.8l-2 3.1",
    ],
  },
  "coque de protection": {
    traits: [
      "M8 2.6h8a2 2 0 0 1 2 2v14.8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4.6a2 2 0 0 1 2-2Z",
      "M9.2 5.4h3.6a1 1 0 0 1 1 1v2.4a1 1 0 0 1-1 1H9.2a1 1 0 0 1-1-1V6.4a1 1 0 0 1 1-1Z",
    ],
    points: [{ cx: 15.4, cy: 6.2, r: 0.8 }],
  },

  // ------------------------------------------------------------------ Audio
  "casque audio": {
    traits: [
      "M4.5 14.5v-2.8a7.5 7.5 0 0 1 15 0v2.8",
      "M4.5 12.8h1.6a1.4 1.4 0 0 1 1.4 1.4v3.4a1.4 1.4 0 0 1-1.4 1.4H4.5a1 1 0 0 1-1-1v-4.2a1 1 0 0 1 1-1Z",
      "M19.5 12.8h-1.6a1.4 1.4 0 0 0-1.4 1.4v3.4a1.4 1.4 0 0 0 1.4 1.4h1.6a1 1 0 0 0 1-1v-4.2a1 1 0 0 0-1-1Z",
    ],
  },
  "écouteurs sans fil": {
    traits: [
      "M8.2 4.8a3 3 0 0 1 3 3v2.4a2.4 2.4 0 0 1-2.4 2.4H8a2.6 2.6 0 0 1 0-5.2",
      "M9.4 12.6v5.2a1.6 1.6 0 0 1-1.6 1.6",
      "M17.4 7.2a2.6 2.6 0 0 1 0 5.2h-.4a2.4 2.4 0 0 1-2.4-2.4V7.8",
      "M16.2 12.6v5.2a1.6 1.6 0 0 0 1.6 1.6",
    ],
  },
  "écouteurs sport": {
    traits: [
      "M7.4 6.6A2.8 2.8 0 0 1 10.2 9.4v1.8a2.8 2.8 0 0 1-5.6 0V9.4a2.8 2.8 0 0 1 2.8-2.8Z",
      "M16.6 6.6a2.8 2.8 0 0 1 2.8 2.8v1.8a2.8 2.8 0 0 1-5.6 0V9.4a2.8 2.8 0 0 1 2.8-2.8Z",
      "M7.4 14c0 4.6 9.2 4.6 9.2 0",
    ],
  },
  "enceinte bluetooth": {
    traits: [
      "M6.5 4.5h11a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18V6a1.5 1.5 0 0 1 1.5-1.5Z",
      "M12 9.6a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 0 1 0-6.8Z",
    ],
    points: [{ cx: 12, cy: 7.2, r: 0.8 }],
  },

  // -------------------------------------------------------------- Bagagerie
  "sac à dos": {
    traits: [
      "M6.6 10.4a5.4 5.4 0 0 1 10.8 0v7.6a2 2 0 0 1-2 2H8.6a2 2 0 0 1-2-2v-7.6Z",
      "M10.4 6.2a1.8 1.8 0 0 1 3.2 0",
      "M6.6 12.4c-1.3.4-1.8 1.5-1.8 2.8",
      "M17.4 12.4c1.3.4 1.8 1.5 1.8 2.8",
      "M9.2 14.2h5.6v4.2",
      "M6.8 11.4h10.4",
    ],
  },
  "sacoche ordinateur": {
    traits: [
      "M4.5 8.5h15a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17v-7a1.5 1.5 0 0 1 1.5-1.5Z",
      "M9 8.4V6.8a1.8 1.8 0 0 1 1.8-1.8h2.4A1.8 1.8 0 0 1 15 6.8v1.6",
      "M3 12.6h18",
      "M10.6 12.6h2.8",
    ],
  },
  "valise cabine": {
    traits: [
      "M6 6.5h12a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 17V8A1.5 1.5 0 0 1 6 6.5Z",
      "M9.6 6.4V4.6a1.2 1.2 0 0 1 1.2-1.2h2.4a1.2 1.2 0 0 1 1.2 1.2v1.8",
      "M8.6 18.5v1.6",
      "M15.4 18.5v1.6",
      "M12 9.4v6",
    ],
  },

  // ------------------------------------------------------------- Chaussures
  boots: {
    traits: [
      "M8 3.6h3.6v8.2c0 1.6.7 2.6 2.1 3.4l3.4 1.9a2 2 0 0 1 1 1.7v1.2H8V3.6Z",
      "M8 15.6h5.2",
    ],
  },
  "chaussures de running": {
    traits: [
      "M3.5 16.6V12h2.8l2.6 1.8 4.6.6c2.4.3 4.4 1.2 6 2.6l1 .9v1.5a1 1 0 0 1-1 1H5a1.5 1.5 0 0 1-1.5-1.5Z",
      "M6.3 12l1.4 2.2",
      "M9.8 13.9l1.2-1.9",
      "M13.4 14.6l1.2-1.8",
    ],
  },
  sandales: {
    traits: [
      "M4.6 17.4h14.8a1.6 1.6 0 0 0 0-3.2H4.6a1.6 1.6 0 0 0 0 3.2Z",
      "M8.2 14.2a4.4 4.4 0 0 1 8.8 0",
      "M6.6 14.2 10.4 9.8",
      "M19.4 15.8c.8-1.8.4-3.6-1-4.8",
    ],
  },
  sneakers: {
    traits: [
      "M3.5 17.4v-5.2h3l2.2 1.4 1.6-2.6 2.8 1.4c2.4 1.2 4.6 1.9 7 2.2v2.8a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5Z",
      "M10.3 11l1.6 2.3",
      "M12.9 12.2l1.4 2",
      "M3.5 16.4h17",
    ],
  },

  // ------------------------------------------------------- Maison connectée
  "ampoule connectée": {
    traits: [
      "M12 3.6a5.4 5.4 0 0 1 3.3 9.7c-.6.5-.9 1.1-.9 1.8v.7H9.6v-.7c0-.7-.3-1.3-.9-1.8A5.4 5.4 0 0 1 12 3.6Z",
      "M9.8 17.6h4.4",
      "M10.6 20h2.8",
    ],
  },
  "caméra de sécurité": {
    traits: [
      "M5.6 3.8h12.8",
      "M12 3.8v2.8",
      "M5.8 6.6h10.4a1.8 1.8 0 0 1 1.8 1.8v3.4a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 11.8V8.4a1.8 1.8 0 0 1 1.8-1.8Z",
      "M18 8.8h1.6a.9.9 0 0 1 .9.9v1.2a.9.9 0 0 1-.9.9H18",
    ],
    points: [{ cx: 6.8, cy: 10.1, r: 0.9 }],
  },
  "prise connectée": {
    traits: [
      "M6.5 4.5h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z",
      "M12 8.4v3.4",
      "M9.6 9.6a3.4 3.4 0 1 0 4.8 0",
    ],
  },
  "thermostat connecté": {
    traits: [
      "M12 3.8a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4Z",
      "M10.6 7.6v5.3a2.6 2.6 0 1 0 2.8 0V7.6a1.4 1.4 0 0 0-2.8 0Z",
      "M14.6 9.2h1.8",
      "M14.6 11.4h1.2",
    ],
    points: [{ cx: 12, cy: 15.4, r: 1.2 }],
  },

  // --------------------------------------------------------------- Wearable
  "bague connectée": {
    traits: [
      "M12 6.4c4.1 0 7.4 2.1 7.4 4.6S16.1 15.6 12 15.6 4.6 13.5 4.6 11s3.3-4.6 7.4-4.6Z",
      "M12 8.6c2.5 0 4.6 1.1 4.6 2.4s-2.1 2.4-4.6 2.4-4.6-1.1-4.6-2.4S9.5 8.6 12 8.6Z",
      "M4.6 11v1.6c0 2.5 3.3 4.6 7.4 4.6s7.4-2.1 7.4-4.6V11",
    ],
    points: [{ cx: 12, cy: 16.4, r: 0.8 }],
  },
  "bracelet d'activité": {
    traits: [
      "M9.6 7.6h4.8a1.6 1.6 0 0 1 1.6 1.6v5.6a1.6 1.6 0 0 1-1.6 1.6H9.6A1.6 1.6 0 0 1 8 14.8V9.2a1.6 1.6 0 0 1 1.6-1.6Z",
      "M9.4 7.5 9 4.6a1.2 1.2 0 0 1 1.2-1.4h3.6A1.2 1.2 0 0 1 15 4.6l-.4 2.9",
      "M9.4 16.5 9 19.4a1.2 1.2 0 0 0 1.2 1.4h3.6a1.2 1.2 0 0 0 1.2-1.4l-.4-2.9",
      "M10.4 10.8l1.4 1.6 2-3",
    ],
  },
  "montre connectée": {
    traits: [
      "M12 6.4a5.6 5.6 0 1 1 0 11.2 5.6 5.6 0 0 1 0-11.2Z",
      "M8.8 6.9 9.2 3.6h5.6l.4 3.3",
      "M8.8 17.1l.4 3.3h5.6l.4-3.3",
      "M12 9.4v2.9l2 1.3",
      "M18 10.6v2.8",
    ],
  },
};

/** Dessin d'une sous-catégorie, ou `undefined` si on n'en a pas. */
export function glypheFor(subcategory?: string | null): Glyphe | undefined {
  if (!subcategory) return undefined;
  return GLYPHES[subcategory.trim().toLowerCase()];
}

/** Sous-catégories dessinées (sert aux tests : aucune ne doit manquer). */
export const SOUS_CATEGORIES_DESSINEES = Object.keys(GLYPHES);
