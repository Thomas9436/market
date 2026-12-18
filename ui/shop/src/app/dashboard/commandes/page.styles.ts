import { css, type Theme } from "@emotion/react";

export const colonnes = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(3)};
`;

export const filtres = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.spacing(1)};
  margin-bottom: ${theme.spacing(2)};
`;

export const pagination = (theme: Theme) => css`
  display: flex;
  align-items: center;
  gap: ${theme.spacing(2)};
  margin-top: ${theme.spacing(2)};
  color: ${theme.palette.text.secondary};
  font-size: 0.8125rem;
`;

export const note = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.6;
`;

/** Référence en chasse fixe : les huit chiffres s'alignent d'une ligne à l'autre. */
export const reference = (theme: Theme) => css`
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  font-family: ui-monospace, "SFMono-Regular", Menlo, monospace;
  font-size: 0.8125rem;
  color: ${theme.palette.primary.main};
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;

  &:hover,
  &[aria-pressed="true"] {
    text-decoration-color: currentColor;
  }
  &[aria-pressed="true"] {
    font-weight: 700;
  }
`;

export const canal = (theme: Theme) => css`
  text-transform: capitalize;
  color: ${theme.palette.text.secondary};
`;
