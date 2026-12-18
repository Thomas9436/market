import { css, type Theme } from "@emotion/react";

export const colonnes = (theme: Theme) => css`
  display: grid;
  gap: ${theme.spacing(3)};
`;

export const barre = (theme: Theme) => css`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: ${theme.spacing(2)};
  flex-wrap: wrap;
  margin-bottom: ${theme.spacing(2)};
`;

export const recherche = css`
  flex: 1 1 280px;
  max-width: 380px;
`;

export const produit = css`
  display: flex;
  flex-direction: column;
  min-width: 0;
`;

export const nom = (theme: Theme) => css`
  color: ${theme.palette.text.primary};
  font-weight: 500;
`;

export const sku = (theme: Theme) => css`
  font-family: ui-monospace, "SFMono-Regular", Menlo, monospace;
  font-size: 0.6875rem;
  color: ${theme.palette.text.secondary};
`;

/** Action de ligne : un vrai bouton à bordure, pas un mot gris perdu. */
export const action = (theme: Theme) => css`
  padding: ${theme.spacing(0.5, 1.25)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.pill}px;
  background: ${theme.palette.background.paper};
  color: ${theme.palette.text.primary};
  font: inherit;
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color ${theme.market.motion}, background ${theme.market.motion};

  &:hover {
    border-color: ${theme.palette.primary.main};
    color: ${theme.palette.primary.main};
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

export const actionDiscrete = (theme: Theme) => css`
  ${action(theme)};
  border-color: transparent;
  background: transparent;
  color: ${theme.palette.text.secondary};

  &:hover {
    border-color: ${theme.palette.error.main};
    color: ${theme.palette.error.main};
  }
`;

export const succes = (theme: Theme) => css`
  margin: ${theme.spacing(0, 0, 2)};
  padding: ${theme.spacing(1.25, 1.75)};
  border: 1px solid ${theme.palette.success.main};
  border-radius: ${theme.market.radius.md}px;
  background: color-mix(in srgb, ${theme.palette.success.main} 8%, transparent);
  color: ${theme.palette.success.main};
  font-size: 0.875rem;
`;

export const actions = (theme: Theme) => css`
  display: flex;
  gap: ${theme.spacing(0.5)};
`;

export const note = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.6;
`;
