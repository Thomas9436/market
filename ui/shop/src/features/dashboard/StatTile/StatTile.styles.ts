import { css, type Theme } from "@emotion/react";

const TONS = {
  neutre: (theme: Theme) => theme.palette.divider,
  alerte: (theme: Theme) => theme.palette.warning.main,
  critique: (theme: Theme) => theme.palette.error.main,
} as const;

export const tuile =
  (ton: keyof typeof TONS) =>
  (theme: Theme) => css`
    padding: ${theme.spacing(2, 2.25)};
    border: 1px solid ${TONS[ton](theme)};
    border-radius: ${theme.market.radius.md}px;
    background: ${ton === "neutre"
      ? theme.palette.background.paper
      : `color-mix(in srgb, ${TONS[ton](theme)} 7%, ${theme.palette.background.paper})`};
  `;

export const libelle = (theme: Theme) => css`
  margin: 0;
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
`;

export const valeur = (theme: Theme) => css`
  margin: ${theme.spacing(0.75, 0, 0)};
  font-size: 1.75rem;
  line-height: 1.1;
  font-weight: 600;
  /* Chiffres tabulaires : les colonnes ne dansent pas quand la valeur change. */
  font-variant-numeric: tabular-nums;
`;

export const detail = (theme: Theme) => css`
  margin: ${theme.spacing(0.5, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.5;
`;
