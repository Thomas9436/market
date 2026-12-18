import type { ReactNode } from "react";

export interface ChipProps {
  children: ReactNode;
  /** Puce active (filtre appliqué). */
  selected?: boolean;
  /** Compteur discret affiché à droite du libellé. */
  count?: number;
  onClick?: () => void;
}
