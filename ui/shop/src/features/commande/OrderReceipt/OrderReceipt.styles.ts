import { css, type Theme } from "@emotion/react";

export const root = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(4)};
`;

export const entete = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1.5)};
  padding-bottom: ${theme.spacing(3)};
  border-bottom: 1px solid ${theme.palette.divider};
`;

export const reference = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h2.fontFamily};
  font-size: clamp(1.75rem, 3.5vw, 2.5rem);
  font-weight: 400;
  letter-spacing: -0.015em;
`;

export const date = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  color: ${theme.palette.text.secondary};
`;

export const etat = (theme: Theme) => css`
  display: inline-flex;
  align-items: center;
  gap: ${theme.spacing(1)};
  align-self: flex-start;
  padding: ${theme.spacing(0.5, 1.5)};
  border-radius: ${theme.market.radius.pill}px;
  font-size: 0.8125rem;
  font-weight: 600;
`;

export const etatOk = (theme: Theme) => css`
  background: color-mix(in srgb, ${theme.palette.success.main} 14%, transparent);
  color: ${theme.palette.success.main};
`;

export const etatAttente = (theme: Theme) => css`
  background: color-mix(in srgb, ${theme.palette.warning.main} 14%, transparent);
  color: ${theme.palette.warning.main};
`;

export const etatEchec = (theme: Theme) => css`
  background: color-mix(in srgb, ${theme.palette.error.main} 12%, transparent);
  color: ${theme.palette.error.main};
`;

export const explication = (theme: Theme) => css`
  margin: 0;
  max-width: 62ch;
  line-height: 1.7;
  color: ${theme.palette.text.secondary};
`;

export const lignes = (theme: Theme) => css`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1.5)};
`;

export const ligne = (theme: Theme) => css`
  display: grid;
  grid-template-columns: 1fr auto;
  gap: ${theme.spacing(2)};
  align-items: baseline;
  font-size: 0.9375rem;
  color: ${theme.palette.text.primary};
`;

export const ligneNom = (theme: Theme) => css`
  margin: 0;
  font-weight: 600;
  color: ${theme.palette.text.primary};
`;

export const ligneDetail = (theme: Theme) => css`
  margin: 0;
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};
`;

export const montant = (theme: Theme) => css`
  font-variant-numeric: tabular-nums;
  font-weight: 600;
`;

export const total = (theme: Theme) => css`
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: ${theme.spacing(2)};
  margin: 0;
  padding-top: ${theme.spacing(2)};
  border-top: 1px solid ${theme.palette.divider};
  font-size: 1rem;

  strong {
    font-family: ${theme.typography.h2.fontFamily};
    font-size: 1.5rem;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
`;

export const livraison = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  color: ${theme.palette.text.secondary};
`;

export const section = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2)};
`;

export const sousTitre = (theme: Theme) => css`
  margin: 0;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;
