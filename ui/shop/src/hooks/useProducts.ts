"use client";

import { useCallback, useEffect, useState } from "react";
import type { Product } from "@/services/catalog.types";
import { fetchProducts } from "@/services/shopApi";
import type { UseProductsParams, UseProductsResult } from "./useProducts.types";

/**
 * Charge la liste des produits depuis le BFF. Tout l'état d'appel (chargement,
 * erreur, annulation) vit ici : les composants d'affichage restent de l'UI pure
 * et se testent sans réseau.
 */
export function useProducts(params: UseProductsParams = {}): UseProductsResult {
  const { text, category, limit, offset } = params;
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [tentative, setTentative] = useState(0);

  const refetch = useCallback(() => setTentative((n) => n + 1), []);

  useEffect(() => {
    // AbortController : une frappe rapide dans la recherche ne laisse pas une
    // réponse lente écraser une réponse plus récente.
    const controleur = new AbortController();
    let vivant = true;

    setLoading(true);
    setError(undefined);

    fetchProducts({ text, category, limit, offset }, controleur.signal)
      .then((page) => {
        if (!vivant) return;
        setProducts(page.items);
        setTotal(page.total);
      })
      .catch((err: unknown) => {
        if (!vivant || controleur.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Catalogue indisponible.");
        setProducts([]);
        setTotal(0);
      })
      .finally(() => {
        if (vivant) setLoading(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, [text, category, limit, offset, tentative]);

  return { products, total, loading, error, refetch };
}
