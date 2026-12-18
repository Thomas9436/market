"use client";

import { useEffect, useState } from "react";
import { fetchOrder, ShopApiError } from "@/services/shopApi";
import type { Order } from "@/services/orders.types";
import type { UseOrderResult } from "./useOrder.types";

/**
 * Suivi d'une commande.
 *
 * Le 403 est distingué du 404 : « cette commande n'est pas la vôtre » et
 * « cette commande n'existe pas » n'appellent pas le même écran, et confondre
 * les deux reviendrait à confirmer l'existence d'une commande à quelqu'un qui
 * n'y a pas droit.
 */
export function useOrder(orderRef: string): UseOrderResult {
  const [order, setOrder] = useState<Order | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const controleur = new AbortController();
    let vivant = true;

    setLoading(true);
    setError(undefined);
    setForbidden(false);
    setNotFound(false);

    fetchOrder(orderRef, controleur.signal)
      .then((commande) => {
        if (vivant) setOrder(commande);
      })
      .catch((err: unknown) => {
        if (!vivant || controleur.signal.aborted) return;
        if (err instanceof ShopApiError && err.status === 403) {
          setForbidden(true);
          return;
        }
        if (err instanceof ShopApiError && (err.status === 404 || err.status === 400)) {
          setNotFound(true);
          return;
        }
        setError(err instanceof Error ? err.message : "Suivi indisponible.");
      })
      .finally(() => {
        if (vivant) setLoading(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, [orderRef]);

  return { order, loading, forbidden, notFound, error };
}
