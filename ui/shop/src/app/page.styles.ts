import { css, type Theme } from "@emotion/react";

export const main = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  padding: ${theme.spacing(0, 3, 10)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(0, 2, 6)};
  }
`;

/**
 * Bandeau d'accueil éditorial : le texte et la recherche à gauche, une
 * mosaïque de quatre VRAIS produits à droite. Avant, la recherche flottait
 * seule au bord droit et la moitié du bandeau restait vide.
 */
export const hero = (theme: Theme) => css`
  padding: ${theme.spacing(8, 0, 7)};
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  align-items: center;
  gap: ${theme.spacing(8)};

  ${theme.breakpoints.down("md")} {
    grid-template-columns: 1fr;
    gap: ${theme.spacing(5)};
    padding: ${theme.spacing(5, 0, 4)};
  }
`;

export const heroText = css`
  min-width: 0;
`;

export const eyebrow = (theme: Theme) => css`
  margin: 0 0 ${theme.spacing(2)};
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${theme.palette.primary.main};
`;

export const title = (theme: Theme) => css`
  margin: 0;
  max-width: 18ch;
  font-family: ${theme.typography.h1.fontFamily};
  font-size: clamp(2.5rem, 5.4vw, 4.25rem);
  font-weight: 400;
  line-height: 1.02;
  letter-spacing: -0.025em;
`;

/** Mot en italique dans le titre : une respiration, signature éditoriale. */
export const titleAccent = (theme: Theme) => css`
  font-style: italic;
  color: ${theme.palette.primary.main};
`;

export const lede = (theme: Theme) => css`
  margin: ${theme.spacing(2.5, 0, 0)};
  max-width: 46ch;
  color: ${theme.palette.text.secondary};
  font-size: 1.0625rem;
  line-height: 1.65;
`;

/** Recherche principale : grande, avec loupe, au cœur du bandeau. */
export const search = (theme: Theme) => css`
  position: relative;
  margin-top: ${theme.spacing(4)};
  max-width: 520px;
  display: flex;
  align-items: center;
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.background.paper};
  box-shadow: 0 6px 24px -14px rgba(31, 24, 16, 0.25);
  transition: border-color ${theme.market.motion}, box-shadow ${theme.market.motion};

  &:focus-within {
    border-color: ${theme.palette.primary.main};
    box-shadow: 0 0 0 4px color-mix(in srgb, ${theme.palette.primary.main} 14%, transparent);
  }
`;

export const searchIcon = (theme: Theme) => css`
  position: absolute;
  left: ${theme.spacing(2.25)};
  width: 20px;
  height: 20px;
  fill: none;
  stroke: ${theme.palette.text.secondary};
  stroke-width: 1.8;
  stroke-linecap: round;
  pointer-events: none;
`;

export const searchInput = (theme: Theme) => css`
  flex: 1;
  min-width: 0;
  height: 56px;
  padding: ${theme.spacing(0, 6, 0, 6.5)};
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 1rem;
  outline: none;

  &::placeholder {
    color: ${theme.palette.text.secondary};
    opacity: 0.8;
  }

  /* La croix native de Chrome ferait doublon avec la nôtre. */
  &::-webkit-search-cancel-button {
    display: none;
  }

  &:focus-visible {
    outline: none;
  }
`;

export const searchClear = (theme: Theme) => css`
  position: absolute;
  right: ${theme.spacing(1)};
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: ${theme.palette.text.secondary};
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;

  &:hover {
    background: ${theme.palette.action.hover};
    color: ${theme.palette.text.primary};
  }
`;

export const facts = (theme: Theme) => css`
  list-style: none;
  margin: ${theme.spacing(3, 0, 0)};
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.spacing(1, 3)};
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};

  & strong {
    color: ${theme.palette.text.primary};
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }

  & li {
    display: flex;
    align-items: center;
    gap: ${theme.spacing(0.5)};
  }

  & li + li::before {
    content: "";
    width: 4px;
    height: 4px;
    margin-right: ${theme.spacing(2)};
    border-radius: 50%;
    background: ${theme.palette.divider};
  }
`;

/** Mosaïque 2 × 2 décalée : la deuxième colonne descend d'un cran. */
export const mosaic = (theme: Theme) => css`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: ${theme.spacing(2)};

  ${theme.breakpoints.down("md")} {
    display: none;
  }
`;

export const mosaicPlaceholder = (theme: Theme) => css`
  aspect-ratio: 1;
  border-radius: ${theme.market.radius.lg}px;
  background: ${theme.palette.action.hover};

  ${theme.breakpoints.down("md")} {
    display: none;
  }
`;

export const tile = (index: number) => (theme: Theme) => css`
  position: relative;
  display: block;
  overflow: hidden;
  border-radius: ${theme.market.radius.lg}px;
  transform: translateY(${index % 2 === 1 ? theme.spacing(4) : 0});
  transition: box-shadow ${theme.market.motion};
  box-shadow: ${theme.market.shadow.card};

  & > div {
    transition: transform 420ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  &:hover,
  &:focus-visible {
    box-shadow: ${theme.market.shadow.cardHover};
  }

  &:hover > div,
  &:focus-visible > div {
    transform: scale(1.04);
  }
`;

export const tileLabel = (theme: Theme) => css`
  position: absolute;
  left: ${theme.spacing(1.25)};
  right: ${theme.spacing(1.25)};
  bottom: ${theme.spacing(1.25)};
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.spacing(1)};
  padding: ${theme.spacing(0.75, 1.25)};
  border-radius: ${theme.market.radius.pill}px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(6px);
  color: #15171a;
  font-size: 0.75rem;
`;

export const tileName = css`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

export const tilePrice = css`
  flex: none;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
`;

/**
 * Barre des rubriques, collée sous l'en-tête. Elle s'étend sur TOUTE la
 * largeur avec un fond plein : avant, elle ne couvrait que la colonne de
 * contenu et laissait voir les cartes défiler à travers et sur ses côtés.
 */
export const toolbar = (theme: Theme) => css`
  position: sticky;
  top: 64px;
  z-index: 5;
  margin: ${theme.spacing(0, 0, 3)};
  /* Pleine largeur depuis une colonne centrée. */
  margin-left: calc(50% - 50vw);
  margin-right: calc(50% - 50vw);
  padding: ${theme.spacing(1.25, 0)};
  background: ${theme.palette.background.default};
  border-bottom: 1px solid ${theme.palette.divider};
  scroll-margin-top: 64px;
`;

export const toolbarInner = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  padding: ${theme.spacing(0, 3)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(0, 2)};
  }
`;
