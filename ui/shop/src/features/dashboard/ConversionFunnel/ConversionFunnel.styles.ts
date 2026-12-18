import { css, type Theme } from "@emotion/react";

export const liste = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(1.5)};
  margin: ${theme.spacing(2)} 0 0;
  padding: 0;
  list-style: none;
`;

export const etape = css`
  display: grid;
  gap: 4px;
`;

export const entete = (theme: Theme) => css`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: ${theme.spacing(1)};
  font-size: 0.8125rem;
  color: ${theme.palette.text.primary};
`;

export const chiffre = (theme: Theme) => css`
  font-variant-numeric: tabular-nums;
  color: ${theme.palette.text.secondary};
`;

export const piste = (theme: Theme) => css`
  height: 10px;
  border-radius: 999px;
  background: ${theme.palette.action.hover};
  overflow: hidden;
`;

/** La largeur est la part de l'étape la plus large : l'entonnoir se voit. */
export const remplissage = (partPct: number) => (theme: Theme) => css`
  height: 100%;
  width: ${Math.max(partPct, 1.5)}%;
  border-radius: 999px;
  background: ${theme.palette.primary.main};
  transition: width ${theme.market.motion};
`;

export const detail = (theme: Theme) => css`
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
`;
