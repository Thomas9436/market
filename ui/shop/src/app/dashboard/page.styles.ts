import { css, type Theme } from "@emotion/react";

export const colonnes = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(3)};
`;

export const tuiles = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: ${theme.spacing(2)};
`;

/**
 * Même grille, mais à l'intérieur d'un panneau de demi-largeur : avec le
 * minimum de 190 px, trois tuiles tombaient en 2 + 1 et la troisième
 * s'étalait sur toute la ligne. 150 px laisse les trois côte à côte.
 */
export const tuilesSerrees = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: ${theme.spacing(2)};
`;

export const deux = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
  gap: ${theme.spacing(3)};
`;

export const note = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.6;
`;

/** Intertitre entre deux tableaux d'un même panneau. */
export const sousTitre = (theme: Theme) => css`
  margin: ${theme.spacing(3, 0, 1)};
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;

/** Lien d'action dans une ligne de tableau (« Ajuster → »). */
export const lienAction = (theme: Theme) => css`
  color: ${theme.palette.primary.main};
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;
