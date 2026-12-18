import { css, type Theme } from "@emotion/react";

export const colonnes = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(3)};
`;

export const tuiles = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: ${theme.spacing(2)};
  margin-bottom: ${theme.spacing(3)};
`;

export const liens = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(1)};
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.875rem;

  a {
    color: ${theme.palette.primary.main};
  }
`;

export const note = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.6;
`;

export const fenetres = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${theme.spacing(0.5)};
`;

export const fenetre = (actif: boolean) => (theme: Theme) => css`
  padding: ${theme.spacing(0.5, 1.25)};
  border: 1px solid ${actif ? theme.palette.primary.main : theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${actif ? `color-mix(in srgb, ${theme.palette.primary.main} 12%, transparent)` : "transparent"};
  color: ${actif ? theme.palette.primary.main : theme.palette.text.secondary};
  font: inherit;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid ${theme.palette.primary.main};
    outline-offset: 2px;
  }
`;

export const lienGrafana = (theme: Theme) => css`
  margin-left: ${theme.spacing(1)};
  color: ${theme.palette.primary.main};
  font-size: 0.75rem;
  font-weight: 600;
`;
