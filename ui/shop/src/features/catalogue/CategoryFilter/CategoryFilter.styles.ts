import { css, type Theme } from "@emotion/react";

/**
 * Rangée défilante : sur mobile il y a plus de rubriques que de largeur.
 * `scrollbar-width: none` + dégradés de bord donnent l'affordance sans barre
 * de défilement disgracieuse.
 */
export const root = (theme: Theme) => css`
  display: flex;
  gap: ${theme.spacing(1)};
  overflow-x: auto;
  padding: ${theme.spacing(0.5, 0, 1)};
  scrollbar-width: none;
  -ms-overflow-style: none;
  scroll-snap-type: x proximity;

  &::-webkit-scrollbar {
    display: none;
  }

  & > * {
    scroll-snap-align: start;
    flex: 0 0 auto;
  }
`;
