"use client";

import { useId } from "react";
import { glypheFor } from "@/utils/productGlyph";
import { angleFor, monogramFor, paletteFor } from "@/utils/productVisual";
import * as styles from "./ProductVisual.styles";
import type { ProductVisualProps } from "./ProductVisual.types";

/**
 * Visuel de remplacement pour un produit sans photo (voir
 * src/utils/productVisual.ts pour le pourquoi et les règles).
 *
 * `aria-hidden` : ce visuel est DÉCORATIF. Le nom, la marque et le prix sont
 * déjà dans le texte de la carte ; l'annoncer en plus ne ferait que répéter.
 */
export function ProductVisual({ product, size = "card" }: ProductVisualProps): React.JSX.Element {
  const palette = paletteFor(product.category, product.subcategory);
  const angle = angleFor(product.productId);
  const monogramme = monogramFor(product.brand, product.name);
  // Le dessin de la sous-catégorie quand on en a un ; sinon le monogramme.
  const glyphe = glypheFor(product.subcategory);
  // Identifiant unique : deux filtres SVG de même id se marcheraient dessus.
  const filtreId = `grain-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  return (
    <div css={styles.surface(palette, angle)} aria-hidden data-testid="product-visual">
      {glyphe ? (
        <svg
          css={[styles.dessin, size === "hero" && styles.dessinHero]}
          viewBox="0 0 24 24"
          xmlns="http://www.w3.org/2000/svg"
          data-testid="product-glyph"
        >
          {glyphe.traits.map((d) => (
            <path key={d} d={d} />
          ))}
          {glyphe.points?.map((p) => (
            <circle key={`${p.cx}-${p.cy}`} cx={p.cx} cy={p.cy} r={p.r} fill="currentColor" stroke="none" />
          ))}
        </svg>
      ) : (
        <span css={[styles.monogram, size === "hero" && styles.hero]}>{monogramme}</span>
      )}
      <svg css={styles.grain} xmlns="http://www.w3.org/2000/svg">
        <filter id={filtreId}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={3} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#${filtreId})`} />
      </svg>
    </div>
  );
}
