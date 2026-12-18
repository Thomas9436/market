"use client";

import NextLink from "next/link";
import { useCart } from "@/hooks/useCart";
import * as styles from "./CartLink.styles";
import type { CartLinkProps } from "./CartLink.types";

/**
 * Accès au panier depuis l'en-tête, avec le nombre d'articles.
 *
 * Tant que le panier enregistré n'a pas été relu (`pret`), la pastille affiche
 * zéro : c'est ce que le serveur a rendu, et afficher autre chose provoquerait
 * un écart d'hydratation.
 */
export function CartLink({ className }: CartLinkProps): React.JSX.Element {
  const { articles, pret } = useCart();
  const nombre = pret ? articles : 0;

  return (
    <NextLink
      href="/panier"
      className={className}
      css={styles.root}
      aria-label={
        nombre === 0
          ? "Panier, vide"
          : `Panier, ${nombre} article${nombre > 1 ? "s" : ""}`
      }
    >
      Panier
      <span css={[styles.badge, nombre === 0 && styles.badgeVide]} aria-hidden>
        {nombre}
      </span>
    </NextLink>
  );
}
