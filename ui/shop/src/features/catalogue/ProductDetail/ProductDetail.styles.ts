import { css, type Theme } from "@emotion/react";

/**
 * Deux colonnes sur grand écran : visuel à gauche, décision d'achat à droite.
 * La colonne de droite est `sticky` : sur une fiche longue, le prix et le
 * bouton restent sous les yeux. C'est le schéma de toutes les grandes
 * boutiques, et il n'a rien de décoratif — il sert la conversion.
 */
export const layout = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: ${theme.spacing(6)};
  align-items: start;

  ${theme.breakpoints.down("md")} {
    grid-template-columns: 1fr;
    gap: ${theme.spacing(4)};
  }
`;

export const buy = (theme: Theme) => css`
  position: sticky;
  top: ${theme.spacing(14)};
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2)};

  ${theme.breakpoints.down("md")} {
    position: static;
  }
`;

export const brand = (theme: Theme) => css`
  margin: 0;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;

export const title = (theme: Theme) => css`
  margin: ${theme.spacing(1, 0, 0)};
  font-family: ${theme.typography.h1.fontFamily};
  font-size: clamp(2rem, 4vw, 2.75rem);
  font-weight: 400;
  line-height: 1.08;
  letter-spacing: -0.02em;
`;

export const sku = (theme: Theme) => css`
  margin: ${theme.spacing(1, 0, 0)};
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};
  font-variant-numeric: tabular-nums;
`;

export const price = (theme: Theme) => css`
  margin: 0;
  font-size: 2rem;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
`;

export const description = (theme: Theme) => css`
  margin: 0;
  color: ${theme.palette.text.secondary};
  font-size: 0.9375rem;
  line-height: 1.75;
  max-width: 52ch;
`;

export const specs = (theme: Theme) => css`
  margin: ${theme.spacing(4, 0, 0)};
  padding-top: ${theme.spacing(3)};
  border-top: 1px solid ${theme.palette.divider};
`;

export const specsTitle = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 2)};
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;

/**
 * Tableau de caractéristiques en deux colonnes. Les clés sont LIBRES (c'est la
 * raison du choix de MongoDB, ADR-003) : aucune mise en page ne peut supposer
 * telle ou telle clé selon la catégorie.
 */
export const specsList = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(110px, max-content) 1fr;
  gap: 0;
  margin: 0;
  font-size: 0.875rem;

  dt {
    padding: ${theme.spacing(1.25, 2, 1.25, 0)};
    color: ${theme.palette.text.secondary};
    border-top: 1px solid ${theme.palette.divider};
    text-transform: capitalize;
  }

  dd {
    margin: 0;
    padding: ${theme.spacing(1.25, 0)};
    border-top: 1px solid ${theme.palette.divider};
  }

  /* La première paire n'a pas de filet : il doublerait celui de la section. */
  dt:first-of-type,
  dt:first-of-type + dd {
    border-top: none;
  }
`;

export const tags = (theme: Theme) => css`
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.spacing(0.75)};
  margin: ${theme.spacing(3, 0, 0)};
  padding: 0;
`;

export const tag = (theme: Theme) => css`
  padding: ${theme.spacing(0.375, 1.25)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  font-size: 0.75rem;
  color: ${theme.palette.text.secondary};
`;

/** `display: contents` : la paire dt/dd reste dans la grille du <dl>. */
export const specRow = css`
  display: contents;
`;
