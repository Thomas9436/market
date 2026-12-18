import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  height: 100%;
  background: ${theme.palette.background.paper};
  border-radius: ${theme.market.radius.lg}px;
  border: 1px solid ${theme.palette.divider};
  box-shadow: ${theme.market.shadow.card};
  transition: box-shadow ${theme.market.motion}, border-color ${theme.market.motion},
    transform ${theme.market.motion};
`;

/** Appliqué en plus de `root` quand la carte est cliquable. */
export const interactive = (theme: Theme) => css`
  &:hover,
  &:focus-within {
    border-color: transparent;
    box-shadow: ${theme.market.shadow.cardHover};
    transform: translateY(-3px);
  }

  /* Respecte le réglage système : pas d'animation imposée. */
  @media (prefers-reduced-motion: reduce) {
    transition: none;
    &:hover,
    &:focus-within {
      transform: none;
    }
  }
`;

export const body = (theme: Theme) => css`
  flex: 1;
  padding: ${theme.spacing(2)};
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(0.5)};
`;

export const actions = (theme: Theme) => css`
  padding: ${theme.spacing(0, 2, 2)};
  display: flex;
  gap: ${theme.spacing(1)};
`;

export const link = css`
  text-decoration: none;
  color: inherit;
  display: flex;
  flex: 1;
  flex-direction: column;
`;
