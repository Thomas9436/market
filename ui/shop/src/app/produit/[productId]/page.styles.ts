import { css, type Theme } from "@emotion/react";

export const main = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  padding: ${theme.spacing(4, 3, 8)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(2, 2, 6)};
  }
`;

/** Fil d'Ariane : situe la page et offre un retour sans bouton « précédent ». */
export const breadcrumb = (theme: Theme) => css`
  display: flex;
  align-items: center;
  gap: ${theme.spacing(1)};
  margin-bottom: ${theme.spacing(4)};
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};

  a {
    color: inherit;
    text-decoration: none;

    &:hover {
      color: ${theme.palette.text.primary};
      text-decoration: underline;
      text-underline-offset: 3px;
    }
  }
`;

export const state = (theme: Theme) => css`
  padding: ${theme.spacing(12, 2)};
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${theme.spacing(2)};
`;

export const stateTitle = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h2.fontFamily};
  font-size: 1.75rem;
  font-weight: 400;
`;

export const stateText = (theme: Theme) => css`
  margin: 0;
  max-width: 44ch;
  color: ${theme.palette.text.secondary};
  line-height: 1.7;
`;

/** Squelette de la fiche : reprend la grille à deux colonnes de la vraie page. */
export const skeletonLayout = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: ${theme.spacing(6)};

  ${theme.breakpoints.down("md")} {
    grid-template-columns: 1fr;
  }
`;

export const skeletonColumn = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1.5)};
`;
