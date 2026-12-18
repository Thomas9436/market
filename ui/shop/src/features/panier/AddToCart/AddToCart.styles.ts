import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1.5)};
`;

export const ligne = (theme: Theme) => css`
  display: flex;
  align-items: center;
  gap: ${theme.spacing(1.5)};
`;

/** Compteur : trois cibles tactiles d'au moins 40 px, chiffre tabulaire au
 *  centre pour que la largeur ne saute pas de 9 à 10. */
export const compteur = (theme: Theme) => css`
  display: inline-flex;
  align-items: center;
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.background.paper};
`;

export const pas = (theme: Theme) => css`
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 0;
  background: none;
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 1.125rem;
  line-height: 1;
  cursor: pointer;
  border-radius: ${theme.market.radius.pill}px;
  transition: background ${theme.market.motion};

  &:hover:not(:disabled) {
    background: color-mix(in srgb, ${theme.palette.primary.main} 10%, transparent);
  }

  &:disabled {
    color: ${theme.palette.text.secondary};
    cursor: not-allowed;
  }
`;

export const valeur = (theme: Theme) => css`
  min-width: 2.5ch;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: ${theme.palette.text.primary};
`;

export const message = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  color: ${theme.palette.text.secondary};
`;

export const alerte = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  color: ${theme.palette.warning.main};
`;

export const confirmation = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  color: ${theme.palette.success.main};

  a {
    color: inherit;
    font-weight: 600;
  }
`;
