import { css, type Theme } from "@emotion/react";

export const liste = (theme: Theme) => css`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2)};
`;

export const ligne = (theme: Theme) => css`
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: ${theme.spacing(2)};
  padding-bottom: ${theme.spacing(2)};
  border-bottom: 1px solid ${theme.palette.divider};

  &:last-of-type {
    border-bottom: 0;
    padding-bottom: 0;
  }

  ${theme.breakpoints.down("sm")} {
    grid-template-columns: 1fr auto;
    row-gap: ${theme.spacing(1.5)};
  }
`;

export const identite = (theme: Theme) => css`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(0.25)};
`;

export const nom = (theme: Theme) => css`
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: ${theme.palette.text.primary};

  a {
    color: inherit;
    text-decoration: none;
  }

  a:hover {
    text-decoration: underline;
  }
`;

export const marque = (theme: Theme) => css`
  margin: 0;
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};
`;

export const unitaire = (theme: Theme) => css`
  margin: 0;
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};
  font-variant-numeric: tabular-nums;
`;

export const compteur = (theme: Theme) => css`
  display: inline-flex;
  align-items: center;
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.background.paper};
`;

export const pas = (theme: Theme) => css`
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 0;
  background: none;
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 1.125rem;
  line-height: 1;
  cursor: pointer;
  border-radius: ${theme.market.radius.pill}px;

  &:hover:not(:disabled) {
    background: color-mix(in srgb, ${theme.palette.primary.main} 10%, transparent);
  }

  &:disabled {
    color: ${theme.palette.text.secondary};
    cursor: not-allowed;
  }
`;

export const quantite = (theme: Theme) => css`
  min-width: 2.5ch;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: ${theme.palette.text.primary};
`;

export const montant = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: ${theme.spacing(0.5)};
`;

export const total = (theme: Theme) => css`
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: ${theme.palette.text.primary};
`;

export const retirer = (theme: Theme) => css`
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};
  text-decoration: underline;
  cursor: pointer;

  &:hover {
    color: ${theme.palette.error.main};
  }
`;
