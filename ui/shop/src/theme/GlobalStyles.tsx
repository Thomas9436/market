"use client";

import { Global, css, useTheme } from "@emotion/react";

/**
 * Styles globaux : ce qu'aucun composant ne peut porter seul.
 * Volontairement court — tout le reste vit dans les `*.styles.ts`.
 */
export function GlobalStyles(): React.JSX.Element {
  const theme = useTheme();

  return (
    <Global
      styles={css`
        html {
          -webkit-text-size-adjust: 100%;
          scroll-behavior: smooth;
        }

        @media (prefers-reduced-motion: reduce) {
          html {
            scroll-behavior: auto;
          }
        }

        body {
          /* clip et non hidden : ne casse pas les barres collantes, et empêche
             les bandeaux pleine largeur (100vw) de créer un défilement latéral. */
          overflow-x: clip;
          background-color: ${theme.palette.background.default};
          color: ${theme.palette.text.primary};
          /* Rendu des polices : indispensable pour que le serif reste fin. */
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
          text-rendering: optimizeLegibility;
        }

        ::selection {
          background-color: ${theme.palette.primary.main};
          color: ${theme.palette.primary.contrastText};
        }

        /* Anneau de focus visible UNIQUEMENT au clavier : accessible sans
           polluer la navigation à la souris. */
        :focus-visible {
          outline: 2px solid ${theme.palette.primary.main};
          outline-offset: 2px;
          border-radius: ${theme.market.radius.sm}px;
        }

        img,
        svg {
          display: block;
          max-width: 100%;
        }
      `}
    />
  );
}
