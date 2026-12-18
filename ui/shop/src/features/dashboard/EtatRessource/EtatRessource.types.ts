import type { ErreurRessource } from "@/hooks/useRessource.types";

export interface EtatRessourceProps {
  chargement: boolean;
  erreur?: ErreurRessource;
  /** Relance la lecture (bouton « Réessayer »). */
  recharger?: () => void;
}
