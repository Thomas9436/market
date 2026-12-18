import { css, type Theme } from "@emotion/react";

export const main = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  padding: ${theme.spacing(4, 3, 8)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(2, 2, 6)};
  }
`;

export const titre = (theme: Theme) => css`
  margin: 0 0 ${theme.spacing(4)};
  font-family: ${theme.typography.h2.fontFamily};
  font-size: clamp(1.75rem, 3.5vw, 2.5rem);
  font-weight: 400;
  letter-spacing: -0.015em;
`;

/** Deux colonnes : les lignes à gauche, le récapitulatif collé à droite. */
export const layout = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(320px, 1fr);
  gap: ${theme.spacing(6)};
  align-items: start;

  ${theme.breakpoints.down("md")} {
    grid-template-columns: 1fr;
    gap: ${theme.spacing(4)};
  }
`;

export const recapitulatif = (theme: Theme) => css`
  position: sticky;
  top: calc(var(--market-header-h, 64px) + ${theme.spacing(3)});
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2.5)};
  padding: ${theme.spacing(3)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.lg}px;
  background: ${theme.palette.background.paper};
  box-shadow: ${theme.market.shadow.card};

  ${theme.breakpoints.down("md")} {
    position: static;
  }
`;

export const totaux = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1)};
  padding-bottom: ${theme.spacing(2)};
  border-bottom: 1px solid ${theme.palette.divider};
`;

export const ligneTotal = (theme: Theme) => css`
  display: flex;
  justify-content: space-between;
  gap: ${theme.spacing(2)};
  margin: 0;
  font-size: 0.875rem;
  color: ${theme.palette.text.secondary};

  strong {
    color: ${theme.palette.text.primary};
    font-variant-numeric: tabular-nums;
  }
`;

export const grandTotal = (theme: Theme) => css`
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: ${theme.spacing(2)};
  margin: 0;
  font-size: 1rem;
  color: ${theme.palette.text.primary};

  strong {
    font-family: ${theme.typography.h2.fontFamily};
    font-size: 1.75rem;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
`;

export const vide = (theme: Theme) => css`
  padding: ${theme.spacing(6, 2, 10)};
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${theme.spacing(2)};
`;

export const videTexte = (theme: Theme) => css`
  margin: 0;
  max-width: 46ch;
  color: ${theme.palette.text.secondary};
  line-height: 1.7;
`;

/** Encadré « connectez-vous pour commander » à la place du formulaire. */
export const connexion = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2)};
  padding: ${theme.spacing(2)};
  border: 1px dashed ${theme.palette.divider};
  border-radius: ${theme.market.radius.md}px;
`;
