import { css, type Theme } from "@emotion/react";

export const main = (theme: Theme) => css`
  max-width: 820px;
  margin: 0 auto;
  padding: ${theme.spacing(4, 3, 8)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(2, 2, 6)};
  }
`;

export const state = (theme: Theme) => css`
  padding: ${theme.spacing(10, 2)};
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${theme.spacing(2)};
`;

export const stateTitle = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h2.fontFamily};
  font-size: 1.75rem;
  font-weight: 400;
`;

export const stateText = (theme: Theme) => css`
  margin: 0;
  max-width: 52ch;
  color: ${theme.palette.text.secondary};
  line-height: 1.7;
`;

export const actions = (theme: Theme) => css`
  display: flex;
  gap: ${theme.spacing(1.5)};
  flex-wrap: wrap;
  justify-content: center;
  margin-top: ${theme.spacing(4)};
`;

export const squelette = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1.5)};
`;
