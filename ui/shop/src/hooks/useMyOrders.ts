"use client";

import { useCallback, useEffect, useState } from "react";
import type { OrderSummary } from "@/services/orders.types";
import type { UseMyOrdersResult } from "./useMyOrders.types";

/**
 * Les commandes de la personne connectée (`GET /api/orders`).
 *
 * Le navigateur ne dit pas de qui il demande les commandes : le BFF lit le
 * courriel dans le cookie `httpOnly` de session. Un 401 n'est donc pas une
 * erreur à afficher en rouge — c'est « connectez-vous d'abord ».
 */
export function useMyOrders(): UseMyOrdersResult {
  const [commandes, setCommandes] = useState<OrderSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [chargement, setChargement] = useState(true);
  const [nonConnecte, setNonConnecte] = useState(false);
  const [erreur, setErreur] = useState<string | undefined>(undefined);
  const [tour, setTour] = useState(0);

  const recharger = useCallback(() => setTour((n) => n + 1), []);

  useEffect(() => {
    const controleur = new AbortController();
    let vivant = true;
    setChargement(true);

    fetch("/api/orders", { signal: controleur.signal, headers: { accept: "application/json" } })
      .then(async (res) => {
        if (!vivant) return;
        if (res.status === 401) {
          setNonConnecte(true);
          setCommandes([]);
          return;
        }
        if (!res.ok) {
          setErreur("Vos commandes ne sont pas joignables pour le moment.");
          return;
        }
        const corps = (await res.json()) as { items: OrderSummary[]; total: number };
        setNonConnecte(false);
        setErreur(undefined);
        setCommandes(corps.items ?? []);
        setTotal(corps.total ?? 0);
      })
      .catch((err: unknown) => {
        if (!vivant || (err as Error).name === "AbortError") return;
        setErreur("Serveur injoignable.");
      })
      .finally(() => {
        if (vivant) setChargement(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, [tour]);

  return { commandes, total, chargement, nonConnecte, erreur, recharger };
}
