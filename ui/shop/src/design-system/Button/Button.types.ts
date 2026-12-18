import type { ButtonProps as MuiButtonProps } from "@mui/material/Button";

export type ButtonVariant = "primary" | "secondary" | "ghost";

export interface ButtonProps
  extends Omit<MuiButtonProps, "variant" | "color" | "size"> {
  /** Intention visuelle. `primary` = action principale, une seule par écran. */
  variant?: ButtonVariant;
  /** Occupe toute la largeur disponible (utile en mobile). */
  block?: boolean;
  /** Affiche un état d'attente et désactive le bouton. */
  loading?: boolean;
}
