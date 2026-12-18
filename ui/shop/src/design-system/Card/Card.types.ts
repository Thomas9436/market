import type { ReactNode } from "react";

export interface CardProps {
  /** Titre de la carte. Rendu en <h3> pour garder une hiérarchie correcte. */
  title?: string;
  /** Ligne secondaire sous le titre (marque, catégorie…). */
  subtitle?: string;
  /** Rend la carte entièrement cliquable (fiche produit). */
  href?: string;
  /** Libellé lu par un lecteur d'écran quand la carte est un lien. */
  ariaLabel?: string;
  /** Zone d'actions en pied de carte. */
  actions?: ReactNode;
  children?: ReactNode;
}
