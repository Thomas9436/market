import { css, type Theme } from "@emotion/react";
import type { VisualPalette } from "@/utils/productVisual";

/**
 * Le dégradé dépend du produit : le style est donc une fonction *curryfiée*
 * (palette, angle) -> (thème) -> css. Emotion accepte cette forme dans le
 * `css` prop et lui passe le thème.
 *
 * Le sélecteur `[data-mui-color-scheme="dark"]` vient de la configuration
 * `cssVariables.colorSchemeSelector` du thème : les teintes claires seraient
 * aveuglantes sur fond sombre.
 */
export const surface = (palette: VisualPalette, angle: number) => (theme: Theme) => css`
  position: relative;
  overflow: hidden;
  /* Conteneur de requête : le monogramme se dimensionne sur la LARGEUR de
     la vignette (unités cqw). Avec un font-size en pourcentage, il valait
     34 % des 16 px hérités, soit une lettre de 5 px — invisible, et la
     grille n'était qu'une suite d'aplats. */
  container-type: inline-size;
  border-radius: ${theme.market.radius.lg}px;
  aspect-ratio: 1 / 1;
  display: grid;
  place-items: center;
  background: linear-gradient(${angle}deg, ${palette.from} 0%, ${palette.to} 100%);
  color: ${palette.ink};
  /* Éclat très doux en haut à gauche : donne du volume au dégradé plat. */
  &::before {
    content: "";
    position: absolute;
    inset: 0;
    background: radial-gradient(
      120% 90% at 22% 12%,
      rgba(255, 255, 255, 0.55) 0%,
      rgba(255, 255, 255, 0) 60%
    );
  }

  [data-mui-color-scheme="dark"] & {
    background: linear-gradient(${angle}deg, ${palette.fromDark} 0%, ${palette.toDark} 100%);
    color: ${palette.inkDark};

    &::before {
      background: radial-gradient(
        120% 90% at 22% 12%,
        rgba(255, 255, 255, 0.1) 0%,
        rgba(255, 255, 255, 0) 60%
      );
    }
  }
`;

export const monogram = (theme: Theme) => css`
  position: relative;
  font-family: ${theme.typography.h1.fontFamily};
  font-size: 34cqw;
  line-height: 1;
  letter-spacing: -0.04em;
  opacity: 0.42;
  user-select: none;
  /* Le monogramme suit le survol de la carte (styles.media du ProductCard). */
  transition: transform ${theme.market.motion};
`;

export const hero = css`
  font-size: 26cqw;
`;

/**
 * Dessin au trait de la sous-catégorie (src/utils/productGlyph.ts).
 * Même logique que le monogramme : la taille est donnée en cqw, donc
 * relative à la LARGEUR de la vignette, et le trait suit la couleur
 * d'encre de la palette (`currentColor`).
 */
export const dessin = (theme: Theme) => css`
  position: relative;
  width: 54cqw;
  height: 54cqw;
  opacity: 0.5;
  fill: none;
  stroke: currentColor;
  stroke-width: 0.85;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform ${theme.market.motion};
`;

export const dessinHero = css`
  width: 42cqw;
  height: 42cqw;
`;

/**
 * Grain. C'est LE détail qui fait qu'un aplat ne ressemble plus à un
 * placeholder : une texture fine casse la platitude du dégradé.
 * `feTurbulence` est généré par le navigateur, aucun fichier image à charger.
 */
export const grain = css`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0.16;
  mix-blend-mode: soft-light;
  pointer-events: none;

  [data-mui-color-scheme="dark"] & {
    opacity: 0.22;
  }
`;
