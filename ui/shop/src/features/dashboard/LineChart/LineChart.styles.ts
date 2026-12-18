import { css, type Theme } from "@emotion/react";

export const figure = css`
  margin: 0;
`;

export const legende = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.spacing(0.75, 2)};
  margin: 0 0 ${theme.spacing(1.5)};
  padding: 0;
  list-style: none;
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;

  > li {
    display: inline-flex;
    align-items: center;
    gap: ${theme.spacing(0.75)};
  }
`;

export const puce = (couleur: string) => css`
  display: inline-block;
  flex: none;
  width: 12px;
  height: 3px;
  border-radius: 2px;
  background: ${couleur};
`;

export const zone = (theme: Theme) => css`
  display: grid;
  grid-template-columns: ${theme.spacing(7)} 1fr;
`;

export const axeY = (theme: Theme) => css`
  position: relative;
  color: ${theme.palette.text.secondary};
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
`;

export const graduation = (hauteurPct: number) => css`
  position: absolute;
  right: 8px;
  bottom: calc(${hauteurPct}% - 0.55em);
  white-space: nowrap;
`;

export const trace = css`
  position: relative;
  cursor: crosshair;
  touch-action: none;
`;

export const svg = css`
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
`;

/** Grille discrète : elle aide à lire une valeur, elle ne doit pas se voir avant les données. */
export const grille = (base: boolean) => (theme: Theme) => css`
  stroke: ${theme.palette.divider};
  stroke-width: 1;
  stroke-dasharray: ${base ? "none" : "3 4"};
`;

export const curseur = (theme: Theme) => css`
  stroke: ${theme.palette.text.secondary};
  stroke-width: 1;
`;

/** Point survolé : 8 px, cerclé du fond pour se détacher de la courbe. */
export const marqueur = (couleur: string) => (theme: Theme) => css`
  position: absolute;
  width: 9px;
  height: 9px;
  margin: -4.5px 0 0 -4.5px;
  border-radius: 50%;
  background: ${couleur};
  box-shadow: 0 0 0 2px ${theme.palette.background.paper};
  pointer-events: none;
`;

export const infobulle = (aGauche: boolean) => (theme: Theme) => css`
  position: absolute;
  top: 0;
  transform: translateX(${aGauche ? "calc(-100% - 12px)" : "12px"});
  display: grid;
  gap: 2px;
  min-width: 150px;
  padding: ${theme.spacing(1, 1.25)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.sm}px;
  background: ${theme.palette.background.paper};
  box-shadow: 0 4px 16px rgb(0 0 0 / 12%);
  color: ${theme.palette.text.primary};
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  white-space: nowrap;
  z-index: 1;
`;

export const ligneInfobulle = (theme: Theme) => css`
  display: flex;
  align-items: center;
  gap: ${theme.spacing(0.75)};
  color: ${theme.palette.text.secondary};

  > b {
    margin-left: auto;
    padding-left: ${theme.spacing(1)};
    color: ${theme.palette.text.primary};
    font-weight: 600;
  }
`;

export const axeX = (theme: Theme) => css`
  display: flex;
  justify-content: space-between;
  padding-top: ${theme.spacing(0.75)};
  color: ${theme.palette.text.secondary};
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
`;

export const pied = (theme: Theme) => css`
  margin: 0;
  color: ${theme.palette.text.secondary};
  font-size: 0.8rem;
`;

export const volet = (theme: Theme) => css`
  margin-top: ${theme.spacing(1.5)};

  > summary {
    cursor: pointer;
    color: ${theme.palette.text.secondary};
    font-size: 0.8125rem;
    padding: ${theme.spacing(0.5, 0)};

    &:hover {
      color: ${theme.palette.text.primary};
    }
  }
`;
