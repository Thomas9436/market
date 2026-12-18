import { css, type Theme } from "@emotion/react";

export const page = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  padding: ${theme.spacing(5, 3, 10)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(4, 2, 8)};
  }
`;

export const entete = (theme: Theme) => css`
  display: flex;
  align-items: baseline;
  gap: ${theme.spacing(2)};
  flex-wrap: wrap;
  margin-bottom: ${theme.spacing(2)};
`;

export const titre = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h1.fontFamily};
  font-size: 2.5rem;
  line-height: 1.05;
  letter-spacing: -0.02em;
`;

export const identite = (theme: Theme) => css`
  margin: 0;
  color: ${theme.palette.text.secondary};
  font-size: 0.875rem;
`;

export const contenu = (theme: Theme) => css`
  padding-top: ${theme.spacing(4)};
`;
