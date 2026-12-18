import { css, keyframes, type Theme } from "@emotion/react";

const balayage = keyframes`
  from { background-position: 200% 0; }
  to   { background-position: -200% 0; }
`;

/**
 * Un balayage plutôt qu'un simple pouls : il suggère un contenu qui arrive, là
 * où un rond qui tourne suggère une attente. Sur une grille, la différence de
 * perception est énorme — l'écran garde sa structure au lieu de clignoter.
 */
export const base = (width?: string) => (theme: Theme) => css`
  width: ${width ?? "100%"};
  background: linear-gradient(
      90deg,
      ${theme.palette.divider} 25%,
      ${theme.palette.action.hover} 50%,
      ${theme.palette.divider} 75%
    )
    0 0 / 200% 100%;
  animation: ${balayage} 1.4s ease-in-out infinite;

  /* Une animation infinie peut gêner ou donner la nausée : on la coupe. */
  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

export const text = (theme: Theme) => css`
  height: 0.8em;
  margin: 0.2em 0;
  border-radius: ${theme.market.radius.sm}px;
`;

export const block = (theme: Theme) => css`
  aspect-ratio: 1 / 1;
  border-radius: ${theme.market.radius.lg}px;
`;
