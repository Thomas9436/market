import { css, type Theme } from "@emotion/react";

export const liste = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(1.25)};
  margin: 0;
  padding: 0;
  list-style: none;
`;

export const ligne = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: ${theme.spacing(0.5, 1.5)};
  align-items: baseline;
  font-size: 0.8rem;
`;

export const libelle = css`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

export const detail = (theme: Theme) => css`
  color: ${theme.palette.text.secondary};
  font-size: 0.7rem;
`;

export const etiquette = (theme: Theme) => css`
  color: ${theme.palette.text.primary};
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

export const rail = (theme: Theme) => css`
  grid-column: 1 / -1;
  height: 8px;
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.divider};
  overflow: hidden;
`;

/** Une seule teinte : la longueur dit la grandeur, la couleur n'ajoute rien. */
export const barre = (pct: number) => (theme: Theme) => css`
  display: block;
  width: max(4px, ${pct}%);
  height: 100%;
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.primary.main};
  transition: width ${theme.market.motion};
`;

export const vide = (theme: Theme) => css`
  margin: 0;
  color: ${theme.palette.text.secondary};
  font-size: 0.8rem;
`;
