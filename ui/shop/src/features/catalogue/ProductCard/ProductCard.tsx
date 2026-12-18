"use client";

import NextLink from "next/link";
import { ProductVisual, Stars } from "@/design-system";
import { formatPriceCents } from "@/utils/price";
import * as styles from "./ProductCard.styles";
import type { ProductCardProps } from "./ProductCard.types";

/**
 * Tuile produit. UI pure : reçoit un produit, n'appelle aucun service.
 *
 * Toute la tuile est UN SEUL lien — pas un lien sur l'image plus un sur le
 * titre. C'est à la fois plus simple à cliquer et plus propre au clavier :
 * une seule tabulation par produit.
 */
export function ProductCard({ product }: ProductCardProps): React.JSX.Element {
  const prix = formatPriceCents(product.priceCents, product.currency);

  return (
    <NextLink
      href={`/produit/${product.productId}`}
      css={styles.root}
      aria-label={`${product.name}, ${product.brand}, ${prix}`}
    >
      <div css={styles.media}>
        <ProductVisual product={product} />
      </div>

      <div css={styles.body}>
        <p css={styles.brand}>{product.brand}</p>
        <h3 css={styles.name}>{product.name}</h3>

        <div css={styles.footer}>
          <p css={styles.price}>{prix}</p>
          {product.rating ? (
            <Stars value={product.rating.average} count={product.rating.count} />
          ) : null}
        </div>
      </div>
    </NextLink>
  );
}
