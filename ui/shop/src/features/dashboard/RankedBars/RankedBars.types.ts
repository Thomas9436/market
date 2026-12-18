export interface BarreClassee {
  cle: string;
  libelle: string;
  valeur: number;
  /** Texte affiché à droite de la barre (valeur formatée, part…). */
  etiquette: string;
  /** Détail secondaire sous le libellé (unités, commandes…). */
  detail?: string;
}

export interface RankedBarsProps {
  lignes: BarreClassee[];
  /** Résumé lu par un lecteur d'écran. */
  titre: string;
  vide?: string;
}
