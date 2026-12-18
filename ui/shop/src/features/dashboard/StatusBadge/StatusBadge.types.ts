export type Niveau = "ok" | "alerte" | "critique" | "inconnu";

export interface StatusBadgeProps {
  /** Texte affiché tel quel (OK, DEGRADE, KO, CRITIQUE…). */
  children: string;
  niveau: Niveau;
  /** Code technique d'origine, montré au survol quand le texte est traduit. */
  code?: string;
}
