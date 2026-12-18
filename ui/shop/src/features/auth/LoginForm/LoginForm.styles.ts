import { css, type Theme } from "@emotion/react";

export const form = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(2)};
`;

/**
 * Message d'erreur annoncé par `role="alert"` : un lecteur d'écran doit
 * apprendre l'échec de la connexion sans que l'utilisateur reparte explorer la
 * page.
 */
export const erreur = (theme: Theme) => css`
  margin: 0;
  padding: ${theme.spacing(1.25, 1.75)};
  border: 1px solid ${theme.palette.error.main};
  border-radius: ${theme.market.radius.md}px;
  color: ${theme.palette.error.main};
  background: color-mix(in srgb, ${theme.palette.error.main} 8%, transparent);
  font-size: 0.875rem;
`;

export const aide = (theme: Theme) => css`
  margin: 0;
  color: ${theme.palette.text.secondary};
  font-size: 0.8125rem;
  line-height: 1.6;
`;
