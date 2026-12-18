export interface EtapeEntonnoir {
  libelle: string;
  valeur: number;
  /** Ce que l'étape veut dire, en une ligne. */
  detail: string;
}

export interface ConversionFunnelProps {
  /** Les étapes, de la plus large à la plus étroite. */
  etapes: EtapeEntonnoir[];
}
