import { css, type Theme } from "@emotion/react";

export const grille = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(220px, 280px) 1fr;
  gap: ${theme.spacing(3)};
  align-items: start;

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }
`;

export const liste = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(1)};
  margin: 0;
  padding: 0;
  list-style: none;
`;

export const intitule = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 1)};
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;

export const choix = (actif: boolean) => (theme: Theme) => css`
  width: 100%;
  display: flex;
  justify-content: space-between;
  gap: ${theme.spacing(1)};
  padding: ${theme.spacing(1, 1.5)};
  border: 1px solid ${actif ? theme.palette.primary.main : theme.palette.divider};
  border-radius: ${theme.market.radius.sm}px;
  background: ${actif ? theme.palette.action.selected : "transparent"};
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.8rem;
  text-align: left;
  cursor: pointer;

  &:hover {
    border-color: ${theme.palette.primary.main};
  }
`;

export const dispo = (theme: Theme) => css`
  color: ${theme.palette.warning.main};
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

export const autre = (theme: Theme) => css`
  display: flex;
  gap: ${theme.spacing(1)};
  /* Le bouton prend la hauteur du champ : alignés, ils se lisent comme un seul contrôle. */
  align-items: stretch;
  margin-top: ${theme.spacing(2)};

  > :first-of-type {
    flex: 1;
    min-width: 0;
  }

  > button {
    flex: none;
    border-radius: ${theme.market.radius.md}px;
  }
`;

export const entete = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: ${theme.spacing(1)};
  margin-bottom: ${theme.spacing(1.5)};
`;

export const motif = (theme: Theme) => css`
  padding: ${theme.spacing(0.75, 1)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.sm}px;
  background: ${theme.palette.background.paper};
  font: inherit;
  font-size: 0.8rem;
`;

export const saisie = (theme: Theme) => css`
  width: 90px;
  padding: ${theme.spacing(0.75, 1)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.sm}px;
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.85rem;
  text-align: right;

  &:focus-visible {
    outline: 2px solid ${theme.palette.primary.main};
    outline-offset: 1px;
  }
`;

export const actions = (theme: Theme) => css`
  display: flex;
  gap: ${theme.spacing(1)};
  align-items: center;
  justify-content: flex-end;
`;

export const message = (ton: "ok" | "erreur") => (theme: Theme) => css`
  margin: ${theme.spacing(1.5, 0, 0)};
  padding: ${theme.spacing(1, 1.5)};
  border-radius: ${theme.market.radius.sm}px;
  font-size: 0.8rem;
  line-height: 1.5;
  background: color-mix(
    in srgb,
    ${ton === "ok" ? theme.palette.success.main : theme.palette.error.main} 12%,
    transparent
  );
  color: ${ton === "ok" ? theme.palette.success.main : theme.palette.error.main};
`;

export const vide = (theme: Theme) => css`
  margin: 0;
  color: ${theme.palette.text.secondary};
  font-size: 0.85rem;
`;
