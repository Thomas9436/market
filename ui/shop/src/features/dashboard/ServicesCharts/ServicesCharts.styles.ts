import { css, type Theme } from "@emotion/react";

export const grille = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: ${theme.spacing(4, 3)};
`;

export const titre = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 1.5)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
`;

export const circuits = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.spacing(1)};
  margin: ${theme.spacing(0, 0, 1.5)};
  padding: 0;
  list-style: none;
  font-size: 0.8rem;
`;

export const note = (theme: Theme) => css`
  margin: ${theme.spacing(1.5, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
`;
