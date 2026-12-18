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

/** Jauge de remplissage : la barre dit en un regard ce que le chiffre précise. */
export const jauge = (theme: Theme) => css`
  position: relative;
  /* inline-block est indispensable : un span inline ignore width et
     height, et la jauge ne s'affichait pas du tout. */
  display: inline-block;
  width: 120px;
  height: 8px;
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.divider};
  overflow: hidden;
`;

export const remplissage =
  (pct: number, satureee: boolean) =>
  (theme: Theme) => css`
    position: absolute;
    inset: 0 auto 0 0;
    width: ${Math.min(100, Math.max(0, pct))}%;
    background: ${satureee ? theme.palette.error.main : theme.palette.primary.main};
  `;

export const note = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.6;
`;
