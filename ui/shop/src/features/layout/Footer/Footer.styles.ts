import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  margin-top: ${theme.spacing(10)};
  border-top: 1px solid ${theme.palette.divider};
  background: ${theme.palette.background.paper};
`;

export const inner = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  padding: ${theme.spacing(6, 3)};
  display: grid;
  grid-template-columns: 1.4fr 1fr 1fr;
  gap: ${theme.spacing(5)};

  ${theme.breakpoints.down("md")} {
    grid-template-columns: 1fr;
    gap: ${theme.spacing(4)};
    padding: ${theme.spacing(5, 2)};
  }
`;

export const brand = (theme: Theme) => css`
  font-family: ${theme.typography.h1.fontFamily};
  font-size: 1.5rem;
  line-height: 1;
  margin: 0 0 ${theme.spacing(1.5)};

  &::after {
    content: ".";
    color: ${theme.palette.primary.main};
  }
`;

export const pitch = (theme: Theme) => css`
  margin: 0;
  max-width: 34ch;
  color: ${theme.palette.text.secondary};
  font-size: 0.875rem;
  line-height: 1.7;
`;

export const columnTitle = (theme: Theme) => css`
  margin: 0 0 ${theme.spacing(1.5)};
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;

export const list = (theme: Theme) => css`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1)};
  font-size: 0.875rem;
  color: ${theme.palette.text.secondary};
`;

export const legal = (theme: Theme) => css`
  border-top: 1px solid ${theme.palette.divider};
  padding: ${theme.spacing(2.5, 3)};
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.spacing(1, 2)};
  justify-content: space-between;
  font-size: 0.75rem;
  color: ${theme.palette.text.secondary};
`;
