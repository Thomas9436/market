export interface ErreurRessource {
  /** Code HTTP rendu par le serveur, conservé tel quel (401, 403, 503…). */
  status: number;
  message: string;
}

export interface UseRessourceOptions {
  /**
   * Relit la ressource toutes les N millisecondes, sans repasser par l'état
   * « chargement » : les chiffres changent en place, l'écran ne clignote pas.
   * La relecture est suspendue tant que l'onglet du navigateur est caché.
   */
  rafraichirToutesLesMs?: number;
}

export interface UseRessourceResult<T> {
  donnees?: T;
  erreur?: ErreurRessource;
  chargement: boolean;
  recharger: () => void;
}
