"use client";

import { useEffect, useState } from "react";
import type { Product } from "@/services/catalog.types";
import { fetchProduct, ShopApiError } from "@/services/shopApi";
import type { UseProductResult } from "./useProduct.types";

/** Charge une fiche produit. Distingue « introuvable » d'une vraie panne. */
export function useProduct(productId: number): UseProductResult {
  const [product, setProduct] = useState<Product | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const controleur = new AbortController();
    let vivant = true;

    setLoading(true);
    setError(undefined);
    setNotFound(false);

    fetchProduct(productId, controleur.signal)
      .then((p) => {
        if (vivant) setProduct(p);
      })
      .catch((err: unknown) => {
        if (!vivant || controleur.signal.aborted) return;
        if (err instanceof ShopApiError && err.status === 404) {
          setNotFound(true);
          setProduct(undefined);
          return;
        }
        setError(err instanceof Error ? err.message : "Fiche produit indisponible.");
      })
      .finally(() => {
        if (vivant) setLoading(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, [productId]);

  return { product, loading, notFound, error };
}
