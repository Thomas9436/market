import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  appearance: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: ${theme.spacing(0.75)};
  padding: ${theme.spacing(0.875, 1.75)};
  border-radius: ${theme.market.radius.pill}px;
  border: 1px solid ${theme.palette.divider};
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;
  transition: border-color ${theme.market.motion}, background-color ${theme.market.motion},
    color ${theme.market.motion};

  &:hover {
    border-color: ${theme.palette.text.secondary};
  }
`;

export const selected = (theme: Theme) => css`
  background: ${theme.palette.primary.main};
  border-color: ${theme.palette.primary.main};
  color: ${theme.palette.primary.contrastText};

  &:hover {
    border-color: ${theme.palette.primary.dark};
    background: ${theme.palette.primary.dark};
  }
`;

export const count = (theme: Theme) => css`
  font-variant-numeric: tabular-nums;
  font-size: 0.6875rem;
  opacity: 0.65;
`;
