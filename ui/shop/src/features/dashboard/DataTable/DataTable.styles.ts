import { css, type Theme } from "@emotion/react";

/** Le conteneur défile horizontalement : un tableau ne doit pas casser la page. */
export const cadre = css`
  overflow-x: auto;
`;

export const table = (theme: Theme) => css`
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;

  caption {
    /* Visible des seuls lecteurs d'écran : l'intitulé est déjà dans le Panel. */
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  th,
  td {
    padding: ${theme.spacing(1, 1.25)};
    text-align: left;
    border-bottom: 1px solid ${theme.palette.divider};
    white-space: nowrap;
  }

  th {
    color: ${theme.palette.text.secondary};
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  tbody tr:last-of-type td {
    border-bottom: 0;
  }

  tbody tr:hover td {
    background: color-mix(in srgb, ${theme.palette.primary.main} 4%, transparent);
  }
`;

export const nombre = css`
  text-align: right !important;
  font-variant-numeric: tabular-nums;
`;

export const vide = (theme: Theme) => css`
  margin: 0;
  padding: ${theme.spacing(2, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.875rem;
`;
