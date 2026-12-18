"use client";

import CircularProgress from "@mui/material/CircularProgress";
import MuiButton from "@mui/material/Button";
import * as styles from "./Button.styles";
import type { ButtonProps, ButtonVariant } from "./Button.types";

// Traduction des intentions Market vers les props MUI : le reste de l'appli ne
// connaît que `primary | secondary | ghost`.
const MUI_VARIANT: Record<ButtonVariant, "contained" | "outlined" | "text"> = {
  primary: "contained",
  secondary: "outlined",
  ghost: "text",
};

export function Button({
  variant = "primary",
  block = false,
  loading = false,
  disabled,
  children,
  ...rest
}: ButtonProps): React.JSX.Element {
  return (
    <MuiButton
      // Tableau : les styles conditionnels se composent, le dernier gagne.
      css={[styles.root, variant === "ghost" && styles.ghost, block && styles.block]}
      variant={MUI_VARIANT[variant]}
      color="primary"
      disableElevation
      disabled={disabled ?? loading}
      aria-busy={loading}
      {...rest}
    >
      {loading ? <CircularProgress size={18} aria-label="Chargement" /> : children}
    </MuiButton>
  );
}
