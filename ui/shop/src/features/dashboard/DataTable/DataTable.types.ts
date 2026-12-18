import type { ReactNode } from "react";

export interface Colonne<T> {
  /** En-tête de colonne. */
  titre: string;
  /** Contenu de la cellule. Le composant ne formate rien tout seul. */
  cellule: (ligne: T) => ReactNode;
  /** Aligne à droite : réservé aux nombres (lecture en colonne). */
  nombre?: boolean;
}

export interface DataTableProps<T> {
  colonnes: Colonne<T>[];
  lignes: T[];
  /** Clé stable d'une ligne : jamais l'index, qui change au tri. */
  cle: (ligne: T) => string;
  /** Message affiché quand il n'y a rien — un tableau vide n'est pas une erreur. */
  vide?: string;
  /** Résumé lu par un lecteur d'écran (`<caption>`). */
  legende: string;
}
