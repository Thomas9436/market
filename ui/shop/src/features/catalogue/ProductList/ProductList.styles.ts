import { css, type Theme } from "@emotion/react";

/**
 * `auto-fill` + `minmax` : la grille choisit elle-même son nombre de colonnes.
 * 4 colonnes sur grand écran, 2 sur mobile, sans une seule media query.
 */
export const grid = (theme: Theme) => css`
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: ${theme.spacing(4, 3)};
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));

  ${theme.breakpoints.down("sm")} {
    gap: ${theme.spacing(3, 2)};
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }
`;

export const state = (theme: Theme) => css`
  padding: ${theme.spacing(10, 2)};
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${theme.spacing(2)};
`;

export const stateTitle = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h2.fontFamily};
  font-size: 1.5rem;
  font-weight: 400;
`;

export const stateText = (theme: Theme) => css`
  margin: 0;
  max-width: 44ch;
  color: ${theme.palette.text.secondary};
  font-size: 0.9375rem;
  line-height: 1.7;
`;

export const count = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 3)};
  color: ${theme.palette.text.secondary};
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
`;

/** Tuile d'attente : mêmes proportions que la vraie, pour éviter tout saut. */
export const skeletonCard = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(0.75)};

  & > :first-of-type {
    margin-bottom: ${theme.spacing(1)};
  }
`;

/** Bloc « Voir plus » : où l'on en est, puis l'action. */
export const more = (theme: Theme) => css`
  margin-top: ${theme.spacing(7)};
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${theme.spacing(1.5)};
`;

export const moreCount = (theme: Theme) => css`
  margin: 0;
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};
  font-variant-numeric: tabular-nums;
`;

export const moreTrack = (theme: Theme) => css`
  width: 180px;
  height: 3px;
  margin-bottom: ${theme.spacing(1)};
  border-radius: 3px;
  background: ${theme.palette.divider};
  overflow: hidden;
`;

export const moreFill = (part: number) => (theme: Theme) => css`
  display: block;
  height: 100%;
  width: ${Math.round(Math.min(Math.max(part, 0), 1) * 100)}%;
  background: ${theme.palette.primary.main};
  transition: width ${theme.market.motion};
`;
