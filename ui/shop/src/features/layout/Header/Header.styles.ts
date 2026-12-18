import { css, type Theme } from "@emotion/react";

/**
 * En-tête collant et translucide. Le flou d'arrière-plan est ce qui donne
 * l'impression de qualité quand on défile : le contenu passe DERRIÈRE la barre
 * au lieu d'être masqué par un bandeau opaque.
 */
/**
 * La hauteur est FIXÉE ici et publiée en variable CSS `--market-header-h`.
 * La barre de filtres de l'accueil s'y colle (`top`) : sans cette variable, il
 * faudrait deviner la hauteur, et un écart de quelques pixels laisse le contenu
 * défiler dans l'interstice — ça se voit tout de suite.
 */
export const HEADER_HEIGHT = 64;

export const root = (theme: Theme) => css`
  --market-header-h: ${HEADER_HEIGHT}px;
  position: sticky;
  top: 0;
  z-index: 10;
  background: color-mix(in srgb, ${theme.palette.background.default} 82%, transparent);
  backdrop-filter: saturate(180%) blur(14px);
  box-shadow: ${theme.market.shadow.header};

  /* Repli pour les navigateurs sans backdrop-filter : fond plein. */
  @supports not (backdrop-filter: blur(1px)) {
    background: ${theme.palette.background.default};
  }
`;

export const bar = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  height: ${HEADER_HEIGHT}px;
  padding: ${theme.spacing(0, 3)};
  display: flex;
  align-items: center;
  gap: ${theme.spacing(3)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(0, 2)};
    gap: ${theme.spacing(1.5)};
  }
`;

/**
 * Lien d'évitement : première cible au clavier, invisible jusqu'au focus.
 * Sans lui, un utilisateur au clavier retraverse l'en-tête à chaque page.
 */
export const skipLink = (theme: Theme) => css`
  position: absolute;
  left: ${theme.spacing(2)};
  top: ${theme.spacing(1)};
  z-index: 20;
  padding: ${theme.spacing(1, 2)};
  border-radius: ${theme.market.radius.md}px;
  background: ${theme.palette.primary.main};
  color: ${theme.palette.primary.contrastText};
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
  transform: translateY(-200%);
  transition: transform ${theme.market.motion};

  /* focus-visible et non focus : Next pose le focus en haut de page après
     une navigation côté client, et le lien apparaissait alors tout seul au
     milieu d'une démo à la souris. Au clavier, il s'affiche bien. */
  &:focus-visible {
    transform: translateY(0);
  }
`;

export const brand = (theme: Theme) => css`
  font-family: ${theme.typography.h1.fontFamily};
  font-size: 1.75rem;
  line-height: 1;
  letter-spacing: -0.02em;
  color: ${theme.palette.text.primary};
  text-decoration: none;
  white-space: nowrap;

  /* Le point de la marque : un détail qui signe le logotype. */
  &::after {
    content: ".";
    color: ${theme.palette.primary.main};
  }
`;

export const nav = (theme: Theme) => css`
  display: flex;
  align-items: center;
  gap: ${theme.spacing(0.5)};
  font-size: 0.875rem;

  ${theme.breakpoints.down("md")} {
    display: none;
  }
`;

/**
 * Un lien de navigation est un vrai bouton plat, avec un état ACTIF visible.
 * Avant, les liens étaient du texte gris sans repère : on ne savait jamais sur
 * quelle page on se trouvait.
 */
export const navLink = (actif: boolean) => (theme: Theme) => css`
  position: relative;
  padding: ${theme.spacing(0.75, 1.5)};
  border-radius: ${theme.market.radius.pill}px;
  color: ${actif ? theme.palette.text.primary : theme.palette.text.secondary};
  font-weight: ${actif ? 600 : 400};
  text-decoration: none;
  transition: color ${theme.market.motion}, background ${theme.market.motion};

  &:hover,
  &:focus-visible {
    color: ${theme.palette.text.primary};
    background: ${theme.palette.action.hover};
  }

  &::after {
    content: "";
    position: absolute;
    left: ${theme.spacing(1.5)};
    right: ${theme.spacing(1.5)};
    bottom: 2px;
    height: 2px;
    border-radius: 2px;
    background: ${actif ? theme.palette.primary.main : "transparent"};
  }
`;

/** Zone de droite : compte et panier, séparés de la navigation. */
export const actions = (theme: Theme) => css`
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: ${theme.spacing(1)};
`;

/** Bouton d'ouverture du menu mobile : visible en dessous de md seulement. */
export const burger = (theme: Theme) => css`
  display: none;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.md}px;
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  cursor: pointer;

  ${theme.breakpoints.down("md")} {
    display: inline-flex;
  }
`;

/** Panneau mobile : la même navigation, dépliée sous la barre. */
export const panneauMobile = (theme: Theme) => css`
  display: none;

  ${theme.breakpoints.down("md")} {
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(0.5)};
    padding: ${theme.spacing(1, 2, 2)};
    border-top: 1px solid ${theme.palette.divider};
    background: ${theme.palette.background.default};
  }
`;

export const lienMobile = (actif: boolean) => (theme: Theme) => css`
  padding: ${theme.spacing(1.25, 1)};
  border-radius: ${theme.market.radius.md}px;
  color: ${actif ? theme.palette.primary.main : theme.palette.text.primary};
  font-weight: ${actif ? 600 : 400};
  text-decoration: none;

  &:hover {
    background: ${theme.palette.action.hover};
  }
`;

export const cart = (theme: Theme) => css`
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: ${theme.spacing(0.75)};
  padding: ${theme.spacing(0.875, 1.75)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;

  ${theme.breakpoints.down("md")} {
    margin-left: 0;
  }
`;

export const badge = (theme: Theme) => css`
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.primary.main};
  color: ${theme.palette.primary.contrastText};
  font-size: 0.6875rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
`;
