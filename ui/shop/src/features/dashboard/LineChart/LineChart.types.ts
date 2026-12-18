export interface PointSerie {
  /** Instant, en millisecondes depuis l'époque Unix. */
  t: number;
  /** `null` = pas de mesure : un trou dans la courbe, jamais un zéro. */
  v: number | null;
}

export interface Serie {
  /** Identité stable (nom du service…) : la couleur suit l'entité, pas son rang. */
  cle: string;
  libelle: string;
  couleur: string;
  points: PointSerie[];
}

export interface LineChartProps {
  series: Serie[];
  /** Formate une valeur (axe, infobulle, tableau). */
  formatValeur: (valeur: number) => string;
  /** Formate un instant (axe, infobulle, tableau). */
  formatInstant: (t: number) => string;
  /** Résumé lu par un lecteur d'écran et légende du tableau. */
  titre: string;
  /** Une seule série : aire remplie sous la courbe. */
  aire?: boolean;
  hauteur?: number;
  /** Message quand aucune série n'a de point. */
  vide?: string;
}
