import { css, type Theme } from "@emotion/react";

export const form = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2)};
`;

export const duo = (theme: Theme) => css`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: ${theme.spacing(2)};

  ${theme.breakpoints.down("sm")} {
    grid-template-columns: 1fr;
  }
`;

export const avertissement = (theme: Theme) => css`
  margin: 0;
  padding: ${theme.spacing(1.5, 2)};
  border-left: 3px solid ${theme.palette.secondary.main};
  border-radius: ${theme.market.radius.sm}px;
  background: color-mix(in srgb, ${theme.palette.secondary.main} 8%, transparent);
  font-size: 0.8125rem;
  line-height: 1.5;
  color: ${theme.palette.text.secondary};
`;

export const erreur = (theme: Theme) => css`
  margin: 0;
  padding: ${theme.spacing(1.5, 2)};
  border-left: 3px solid ${theme.palette.error.main};
  border-radius: ${theme.market.radius.sm}px;
  background: color-mix(in srgb, ${theme.palette.error.main} 8%, transparent);
  font-size: 0.875rem;
  line-height: 1.5;
  color: ${theme.palette.error.main};
`;
