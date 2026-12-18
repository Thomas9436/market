import { css, type Theme } from "@emotion/react";

/** Quatre étapes côte à côte : le sens de lecture est le sens de la donnée. */
export const etapes = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: ${theme.spacing(1.5)};
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: etape;

  ${theme.breakpoints.down("lg")} {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  ${theme.breakpoints.down("sm")} {
    grid-template-columns: 1fr;
  }
`;

export const etape = (etat: "fait" | "attente" | "absent") => (theme: Theme) => css`
  display: grid;
  align-content: start;
  gap: ${theme.spacing(0.75)};
  padding: ${theme.spacing(1.5)};
  border: 1px solid ${etat === "fait" ? theme.palette.success.main : theme.palette.divider};
  border-radius: ${theme.market.radius.md}px;
  background: ${etat === "fait" ? `color-mix(in srgb, ${theme.palette.success.main} 6%, transparent)` : "transparent"};
  opacity: ${etat === "absent" ? 0.65 : 1};
  font-size: 0.8rem;
`;

export const titre = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-weight: 700;
  font-size: 0.85rem;
`;

export const ligne = (theme: Theme) => css`
  display: flex;
  justify-content: space-between;
  gap: ${theme.spacing(1)};
  color: ${theme.palette.text.secondary};

  > b {
    color: ${theme.palette.text.primary};
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
`;

export const technique = (theme: Theme) => css`
  color: ${theme.palette.text.secondary};
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.7rem;
  word-break: break-all;
`;

export const pied = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${theme.spacing(1, 2)};
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;

  a {
    color: ${theme.palette.primary.main};
    font-weight: 600;
  }
`;
