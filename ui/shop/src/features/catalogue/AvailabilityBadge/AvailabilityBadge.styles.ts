import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  display: inline-flex;
  align-items: center;
  gap: ${theme.spacing(1)};
  font-size: 0.875rem;
  font-weight: 500;
`;

/**
 * Pastille colorée + TEXTE. Jamais la couleur seule : un daltonien ne
 * distinguerait pas « en stock » de « épuisé ».
 */
export const dot = (couleur: string) => css`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${couleur};
  flex: 0 0 auto;
`;

export const inStock = (theme: Theme) => css`
  color: ${theme.palette.success.main};
`;

export const low = (theme: Theme) => css`
  color: ${theme.palette.warning.main};
`;

export const outOfStock = (theme: Theme) => css`
  color: ${theme.palette.text.secondary};
`;
