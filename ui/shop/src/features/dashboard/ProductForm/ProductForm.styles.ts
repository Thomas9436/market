import { css, type Theme } from "@emotion/react";

export const formulaire = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: ${theme.spacing(2)};
  align-items: start;
`;

export const pleineLargeur = css`
  grid-column: 1 / -1;
`;

export const note = (theme: Theme) => css`
  margin: 0;
  grid-column: 1 / -1;
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.6;
`;
