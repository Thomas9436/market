import type { ReactNode } from "react";

export interface PanelProps {
  titre: string;
  /** Une phrase qui dit D'OÙ vient le chiffre : c'est ce que le jury demande. */
  source?: string;
  /** Contenu à droite du titre (bouton de rechargement, horodatage…). */
  actions?: ReactNode;
  children: ReactNode;
}
