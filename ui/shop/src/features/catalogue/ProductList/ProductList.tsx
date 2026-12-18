"use client";

import { Button, Skeleton } from "@/design-system";
import { ProductCard } from "../ProductCard";
import * as styles from "./ProductList.styles";
import type { ProductListProps } from "./ProductList.types";

const ATTENTE = 8;

/**
 * UI pure : affiche les 4 états d'une liste (chargement, erreur, vide, garnie).
 * Elle ne sait pas d'où viennent les données — c'est le rôle de useProducts.
 */
export function ProductList({
  products,
  total,
  loading,
  error,
  onRetry,
  searchText,
  category,
  onClearFilters,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: ProductListProps): React.JSX.Element {
  if (loading) {
    // Squelettes plutôt qu'un rond qui tourne : la page garde sa structure, et
    // l'attente paraît plus courte. UNE seule annonce vocale pour la grille.
    return (
      <ul css={styles.grid} role="status" aria-busy="true" aria-label="Chargement du catalogue">
        {Array.from({ length: ATTENTE }, (_, i) => (
          <li key={i} css={styles.skeletonCard}>
            <Skeleton variant="block" />
            <Skeleton width="38%" />
            <Skeleton width="85%" />
            <Skeleton width="30%" />
          </li>
        ))}
      </ul>
    );
  }

  if (error) {
    return (
      <div css={styles.state} role="alert">
        <h2 css={styles.stateTitle}>Catalogue momentanément indisponible</h2>
        <p css={styles.stateText}>{error}</p>
        <Button variant="secondary" onClick={onRetry}>
          Réessayer
        </Button>
      </div>
    );
  }

  if (products.length === 0) {
    const filtre = Boolean(searchText || category);
    return (
      <div css={styles.state} role="status">
        <h2 css={styles.stateTitle}>Aucun résultat</h2>
        <p css={styles.stateText}>
          {searchText
            ? `Rien ne correspond à « ${searchText} »${category ? ` dans ${category}` : ""}.`
            : category
              ? `La rubrique ${category} ne contient aucun produit en vente.`
              : "Le catalogue est vide pour le moment."}
        </p>
        {filtre && onClearFilters ? (
          <Button variant="secondary" onClick={onClearFilters}>
            Effacer les filtres
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <p css={styles.count}>
        {total} produit{total > 1 ? "s" : ""}
        {category ? ` dans ${category}` : ""}
        {searchText ? ` pour « ${searchText} »` : ""}
      </p>
      <ul css={styles.grid} aria-label="Produits du catalogue">
        {products.map((produit) => (
          <li key={produit.productId}>
            <ProductCard product={produit} />
          </li>
        ))}
      </ul>
      {hasMore && onLoadMore ? (
        <div css={styles.more}>
          <p css={styles.moreCount}>
            {products.length} affichés sur {total}
          </p>
          <div css={styles.moreTrack} aria-hidden="true">
            <span css={styles.moreFill(products.length / Math.max(total, 1))} />
          </div>
          <Button variant="secondary" onClick={onLoadMore} loading={loadingMore}>
            Voir plus de produits
          </Button>
        </div>
      ) : null}
    </>
  );
}
