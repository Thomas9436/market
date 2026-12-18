import type { TextFieldProps } from "@mui/material/TextField";

export interface InputProps
  extends Omit<TextFieldProps, "variant" | "error" | "helperText"> {
  /** Libellé visible ET accessible : obligatoire, jamais de champ muet. */
  label: string;
  /** Message d'erreur. Non vide ⇒ le champ passe en état invalide. */
  errorMessage?: string;
  /** Aide affichée sous le champ quand il n'y a pas d'erreur. */
  hint?: string;
}
