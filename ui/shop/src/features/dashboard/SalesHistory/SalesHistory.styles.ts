import { css, type Theme } from "@emotion/react";

export const tuiles = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: ${theme.spacing(2)};
  margin-bottom: ${theme.spacing(3)};
`;

export const sousTitre = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 1.5)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
`;

export const classements = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: ${theme.spacing(3)};
  margin-top: ${theme.spacing(3)};
`;

export const note = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
`;
