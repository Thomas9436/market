import { css, type Theme } from "@emotion/react";

export const attente = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(1)};
`;

export const bloc =
  (grave: boolean) =>
  (theme: Theme) => css`
    display: grid;
    gap: ${theme.spacing(1)};
    justify-items: start;
    padding: ${theme.spacing(2, 2.25)};
    border: 1px solid ${grave ? theme.palette.error.main : theme.palette.divider};
    border-radius: ${theme.market.radius.md}px;
    background: ${grave
      ? `color-mix(in srgb, ${theme.palette.error.main} 7%, transparent)`
      : theme.palette.background.default};
  `;

export const code = (theme: Theme) => css`
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: ${theme.palette.text.secondary};
  text-transform: uppercase;
`;

export const texte = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.6;
  color: ${theme.palette.text.primary};
`;

export const precision = (theme: Theme) => css`
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.6;
  color: ${theme.palette.text.secondary};

  code {
    font-size: 0.75rem;
  }
`;
