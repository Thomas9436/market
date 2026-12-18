import { css, type Theme } from "@emotion/react";

/** Les quatre zones, de gauche à droite : le sens du passage des données. */
export const zones = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: ${theme.spacing(1.5)};
  margin: 0 0 ${theme.spacing(2.5)};
  padding: 0;
  list-style: none;

  ${theme.breakpoints.down("md")} {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

export const zone = (actif: boolean) => (theme: Theme) => css`
  position: relative;
  display: grid;
  gap: ${theme.spacing(0.5)};
  width: 100%;
  height: 100%;
  padding: ${theme.spacing(1.5)};
  border: 1px solid ${actif ? theme.palette.primary.main : theme.palette.divider};
  border-radius: ${theme.market.radius.md}px;
  background: ${actif ? `color-mix(in srgb, ${theme.palette.primary.main} 8%, transparent)` : "transparent"};
  color: ${theme.palette.text.primary};
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid ${theme.palette.primary.main};
    outline-offset: 2px;
  }
`;

export const nomZone = css`
  font-weight: 700;
  font-size: 0.9rem;
`;

export const compte = (theme: Theme) => css`
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
`;

export const regle = (theme: Theme) => css`
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.4;
`;

export const deux = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
  gap: ${theme.spacing(3)};
  align-items: start;

  ${theme.breakpoints.down("lg")} {
    grid-template-columns: 1fr;
  }
`;

export const sousTitre = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 1.5)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
`;

export const chemin = css`
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.75rem;
  word-break: break-all;
`;

export const discret = (theme: Theme) => css`
  display: block;
  color: ${theme.palette.text.secondary};
  font-size: 0.7rem;
`;

export const choix = (theme: Theme) => css`
  width: 100%;
  margin-bottom: ${theme.spacing(1.5)};
  padding: ${theme.spacing(0.75, 1)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.sm}px;
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.8rem;
`;

/** Frise des versions : la plus récente en haut, reliées par un trait. */
export const versions = (theme: Theme) => css`
  margin: 0;
  padding: 0;
  border-left: 2px solid ${theme.palette.divider};
  list-style: none;

  /* Le retrait est porté par la ligne, pas par la liste : le point se place
     alors par rapport au trait (-5 px = centré sur ses 2 px), quel que soit
     l'espacement du thème. */
  > li {
    position: relative;
    padding: ${theme.spacing(0, 0, 1.5, 2)};
    font-size: 0.8rem;
  }

  > li::before {
    content: "";
    position: absolute;
    left: -5px;
    top: 4px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${theme.palette.primary.main};
    box-shadow: 0 0 0 2px ${theme.palette.background.paper};
  }
`;

export const version = css`
  font-weight: 700;
  font-variant-numeric: tabular-nums;
`;

export const code = (theme: Theme) => css`
  display: block;
  margin-top: ${theme.spacing(1)};
  padding: ${theme.spacing(1)};
  border-radius: ${theme.market.radius.sm}px;
  background: color-mix(in srgb, ${theme.palette.text.primary} 6%, transparent);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.72rem;
  white-space: pre-wrap;
`;

export const alerte = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 2)};
  color: ${theme.palette.warning.main};
  font-size: 0.8rem;
`;

export const pied = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
`;
