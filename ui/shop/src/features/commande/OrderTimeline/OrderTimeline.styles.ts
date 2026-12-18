import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: ${theme.spacing(1)};
  margin: ${theme.spacing(3, 0)};
  list-style: none;
  padding: 0;

  ${theme.breakpoints.down("sm")} {
    grid-auto-flow: row;
    gap: ${theme.spacing(1.5)};
  }
`;

export const etape = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(1)};
  align-content: start;

  ${theme.breakpoints.down("sm")} {
    grid-template-columns: auto 1fr;
    align-items: center;
  }
`;

/** La barre : pleine pour une étape franchie, en pointillé pour la suite. */
export const barre = (atteinte: boolean, courante: boolean) => (theme: Theme) => css`
  height: 4px;
  border-radius: ${theme.market.radius.pill}px;
  background: ${atteinte ? theme.palette.primary.main : theme.palette.divider};
  ${courante
    ? `box-shadow: 0 0 0 3px ${theme.palette.primary.main}22;`
    : ""}

  ${theme.breakpoints.down("sm")} {
    width: 4px;
    height: 100%;
    min-height: 24px;
  }
`;

export const libelle = (atteinte: boolean, courante: boolean) => (theme: Theme) => css`
  margin: 0;
  font-size: 0.8125rem;
  font-weight: ${courante ? 600 : 400};
  color: ${atteinte ? theme.palette.text.primary : theme.palette.text.secondary};
`;

export const quand = (theme: Theme) => css`
  margin: 0;
  font-size: 0.75rem;
  color: ${theme.palette.text.secondary};
`;

/** Parcours interrompu : on ne fait pas semblant d'attendre la suite. */
export const interrompu = (theme: Theme) => css`
  display: flex;
  align-items: center;
  gap: ${theme.spacing(1)};
  margin: ${theme.spacing(3, 0)};
  padding: ${theme.spacing(1.5, 2)};
  border: 1px solid ${theme.palette.error.main}55;
  border-radius: ${theme.market.radius.md}px;
  background: ${theme.palette.error.main}0D;
  color: ${theme.palette.text.primary};
  font-size: 0.875rem;
`;
