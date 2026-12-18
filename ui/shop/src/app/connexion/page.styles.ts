import { css, type Theme } from "@emotion/react";

export const main = (theme: Theme) => css`
  max-width: 420px;
  margin: 0 auto;
  padding: ${theme.spacing(8, 3, 10)};
`;

export const titre = (theme: Theme) => css`
  margin: 0 0 ${theme.spacing(1)};
  font-family: ${theme.typography.h1.fontFamily};
  font-size: 2.25rem;
  line-height: 1.1;
  letter-spacing: -0.02em;
`;

export const intro = (theme: Theme) => css`
  margin: 0 0 ${theme.spacing(4)};
  color: ${theme.palette.text.secondary};
  line-height: 1.6;
`;
