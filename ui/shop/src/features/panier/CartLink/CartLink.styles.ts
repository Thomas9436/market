import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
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
  text-decoration: none;
  transition:
    border-color ${theme.market.motion},
    background ${theme.market.motion};

  &:hover {
    border-color: ${theme.palette.primary.main};
  }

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

/** Panier vide : la pastille reste, en gris, pour que la barre ne bouge pas. */
export const badgeVide = (theme: Theme) => css`
  background: ${theme.palette.divider};
  color: ${theme.palette.text.secondary};
`;
