"use client";

import { useCallback, useEffect, useState } from "react";
import type { Product } from "@/services/catalog.types";
import { fetchProducts } from "@/services/shopApi";
import type { UseProductFeedParams, UseProductFeedResult } from "./useProductFeed.types";

export const TAILLE_PAGE = 24;

/**
 * Catalogue de la vitrine, page après page (« Voir plus de produits »).
 *
 * Avant, la vitrine affichait « 24 sur 288 produits » et s'arrêtait là : les
 * 264 autres étaient inatteignables sans recherche. Ici chaque page demandée
 * est AJOUTÉE aux précédentes, avec `offset` : la grille ne se vide pas et le
 * défilement reste où il était.
 *
 * Un changement de recherche ou de rubrique repart de la première page.
 */
export function useProductFeed(params: UseProductFeedParams = {}): UseProductFeedResult {
  const { text, category } = params;
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [tentative, setTentative] = useState(0);

  // Nouveau filtre : on repart de zéro.
  useEffect(() => {
    setOffset(0);
  }, [text, category]);

  useEffect(() => {
    const controleur = new AbortController();
    let vivant = true;

    setLoading(true);
    setError(undefined);

    fetchProducts({ text, category, limit: TAILLE_PAGE, offset }, controleur.signal)
      .then((page) => {
        if (!vivant) return;
        setProducts((deja) => (offset === 0 ? page.items : [...deja, ...page.items]));
        setTotal(page.total);
      })
      .catch((err: unknown) => {
        if (!vivant || controleur.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Catalogue indisponible.");
        if (offset === 0) {
          setProducts([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (vivant) setLoading(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, [text, category, offset, tentative]);

  const refetch = useCallback(() => setTentative((n) => n + 1), []);
  const hasMore = products.length < total;
  const loadMore = useCallback(() => {
    if (!loading && hasMore) setOffset(products.length);
  }, [loading, hasMore, products.length]);

  return {
    products,
    total,
    loading: loading && offset === 0,
    loadingMore: loading && offset > 0,
    error,
    hasMore,
    loadMore,
    refetch,
  };
}
