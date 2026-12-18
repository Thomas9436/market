import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  text-decoration: none;
  color: inherit;
  border-radius: ${theme.market.radius.lg}px;
`;

/**
 * Le visuel grossit très légèrement au survol de TOUTE la carte (groupe), pas
 * seulement de l'image : c'est ce qui donne la sensation d'une tuile vivante.
 * `overflow: hidden` ici, pour que le zoom soit rogné par le rayon.
 */
export const media = (theme: Theme) => css`
  overflow: hidden;
  border-radius: ${theme.market.radius.lg}px;
  background: ${theme.palette.action.hover};

  & > * {
    transition: transform 420ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  a:hover &> *,
  a:focus-visible &> * {
    transform: scale(1.04);
  }

  @media (prefers-reduced-motion: reduce) {
    & > * {
      transition: none;
    }
    a:hover &> *,
    a:focus-visible &> * {
      transform: none;
    }
  }
`;

export const body = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(0.5)};
  padding: ${theme.spacing(1.75, 0.25, 0)};
  flex: 1;
`;

export const brand = (theme: Theme) => css`
  margin: 0;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;

export const name = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h3.fontFamily};
  font-size: 1.125rem;
  font-weight: 400;
  line-height: 1.25;
  letter-spacing: -0.01em;
  color: ${theme.palette.text.primary};
  /* Deux lignes maximum : sinon une tuile sur quatre casse l'alignement. */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
`;

export const footer = (theme: Theme) => css`
  margin-top: auto;
  padding-top: ${theme.spacing(1.25)};
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: ${theme.spacing(1)};
`;

export const price = (theme: Theme) => css`
  margin: 0;
  font-size: 1.0625rem;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: ${theme.palette.text.primary};
`;
