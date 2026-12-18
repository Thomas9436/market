import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  display: inline-flex;
  align-items: center;
  gap: ${theme.spacing(0.75)};
`;

/**
 * Deux rangées d'étoiles superposées : la grise en dessous, la pleine au-dessus
 * tronquée à la largeur voulue. C'est ce qui permet une demi-étoile exacte
 * sans jongler avec des icônes différentes.
 */
export const track = css`
  position: relative;
  display: inline-block;
  line-height: 1;
  white-space: nowrap;
`;

export const empty = (theme: Theme) => css`
  color: ${theme.palette.divider};
  letter-spacing: 0.08em;
`;

export const filled = (ratio: number) => (theme: Theme) => css`
  position: absolute;
  inset: 0;
  overflow: hidden;
  width: ${ratio * 100}%;
  color: ${theme.palette.warning.main};
  letter-spacing: 0.08em;
`;

export const count = (theme: Theme) => css`
  font-size: 0.75rem;
  color: ${theme.palette.text.secondary};
`;

/**
 * Visible seulement pour les lecteurs d'écran. `clip-path` plutôt que
 * `display: none`, qui retirerait le texte de l'arbre d'accessibilité.
 */
export const srOnly = css`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
`;
