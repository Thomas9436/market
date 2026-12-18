import { css, type Theme } from "@emotion/react";

// Un `export const` par style, consommé via `css={styles.xxx}` dans le .tsx.
// Les constantes qui dépendent du thème sont des fonctions : Emotion leur passe
// le thème automatiquement. Aucune couleur ni espacement en dur.

export const root = (theme: Theme) => css`
  text-transform: none;
  font-weight: 600;
  letter-spacing: 0.01em;
  /* 48px : cible tactile confortable, et une CTA d'e-commerce doit peser. */
  min-height: 48px;
  padding: ${theme.spacing(1.25, 3)};
  border-radius: ${theme.market.radius.pill}px;
  box-shadow: none;
  transition: transform ${theme.market.motion}, background-color ${theme.market.motion},
    border-color ${theme.market.motion}, box-shadow ${theme.market.motion};

  &:hover {
    box-shadow: none;
  }

  /* Enfoncement au clic : retour tactile sans animation tapageuse. */
  &:active:not(:disabled) {
    transform: scale(0.985);
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
    &:active:not(:disabled) {
      transform: none;
    }
  }
`;

export const block = css`
  width: 100%;
`;

/** Action discrète (retour, lien) : pas de pilule, pas de fond. */
export const ghost = (theme: Theme) => css`
  min-height: 40px;
  padding: ${theme.spacing(0.75, 1.5)};
  border-radius: ${theme.market.radius.md}px;
  color: ${theme.palette.text.secondary};

  &:hover {
    color: ${theme.palette.text.primary};
  }
`;
