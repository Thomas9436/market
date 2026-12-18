"use client";

import MuiTextField from "@mui/material/TextField";
import { useId } from "react";
import * as styles from "./Input.styles";
import type { InputProps } from "./Input.types";

export function Input({
  label,
  errorMessage,
  hint,
  id,
  ...rest
}: InputProps): React.JSX.Element {
  // useId : l'association label <-> champ reste correcte même avec plusieurs
  // instances du même champ sur la page.
  const genere = useId();
  const champId = id ?? genere;
  const invalide = Boolean(errorMessage);

  return (
    <MuiTextField
      css={styles.root}
      id={champId}
      label={label}
      error={invalide}
      helperText={errorMessage ?? hint}
      slotProps={{ formHelperText: { role: invalide ? "alert" : undefined } }}
      {...rest}
    />
  );
}
