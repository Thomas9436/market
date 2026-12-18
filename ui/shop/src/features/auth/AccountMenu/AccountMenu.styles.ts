import { css, type Theme } from "@emotion/react";

export const zone = css`
  position: relative;
  display: inline-flex;
  align-items: center;
`;

/** Visiteur : un bouton de connexion franc, pas un lien gris perdu. */
export const lienConnexion = (theme: Theme) => css`
  display: inline-flex;
  align-items: center;
  gap: ${theme.spacing(0.75)};
  padding: ${theme.spacing(0.875, 1.75)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  font-size: 0.8125rem;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  transition: border-color ${theme.market.motion};

  &:hover,
  &:focus-visible {
    border-color: ${theme.palette.primary.main};
  }
`;

/** Connecté : pastille d'initiales + prénom, qui ouvre le menu. */
export const declencheur = (ouvert: boolean) => (theme: Theme) => css`
  display: inline-flex;
  align-items: center;
  gap: ${theme.spacing(0.75)};
  padding: ${theme.spacing(0.5, 1, 0.5, 0.5)};
  border: 1px solid ${ouvert ? theme.palette.primary.main : theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.8125rem;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color ${theme.market.motion};

  &:hover {
    border-color: ${theme.palette.primary.main};
  }
`;

export const pastille = (theme: Theme) => css`
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: ${theme.palette.primary.main};
  color: ${theme.palette.primary.contrastText};
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.02em;
`;

export const prenom = (theme: Theme) => css`
  ${theme.breakpoints.down("sm")} {
    display: none;
  }
`;

export const menu = (theme: Theme) => css`
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 30;
  min-width: 240px;
  padding: ${theme.spacing(1)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.lg}px;
  background: ${theme.palette.background.paper};
  box-shadow: ${theme.market.shadow.card};
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

export const entete = (theme: Theme) => css`
  padding: ${theme.spacing(1, 1.25, 1.5)};
  border-bottom: 1px solid ${theme.palette.divider};
  margin-bottom: ${theme.spacing(0.5)};
`;

export const nom = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  font-weight: 600;
  color: ${theme.palette.text.primary};
`;

export const email = (theme: Theme) => css`
  margin: 2px 0 0;
  font-size: 0.75rem;
  color: ${theme.palette.text.secondary};
  word-break: break-all;
`;

export const roles = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: ${theme.spacing(1)};
`;

export const role = (theme: Theme) => css`
  padding: ${theme.spacing(0.125, 0.875)};
  border-radius: ${theme.market.radius.pill}px;
  background: color-mix(in srgb, ${theme.palette.primary.main} 12%, transparent);
  color: ${theme.palette.primary.main};
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
`;

export const element = (theme: Theme) => css`
  display: block;
  width: 100%;
  padding: ${theme.spacing(1, 1.25)};
  border: 0;
  border-radius: ${theme.market.radius.md}px;
  background: none;
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.875rem;
  text-align: left;
  text-decoration: none;
  cursor: pointer;

  &:hover,
  &:focus-visible {
    background: ${theme.palette.action.hover};
  }
`;

export const separateur = (theme: Theme) => css`
  height: 1px;
  margin: ${theme.spacing(0.5, 0)};
  background: ${theme.palette.divider};
  border: 0;
`;
