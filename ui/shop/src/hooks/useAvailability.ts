"use client";

import { useEffect, useState } from "react";
import type { Availability } from "@/services/stock.types";
import { fetchAvailability } from "@/services/shopApi";
import type { UseAvailabilityResult } from "./useAvailability.types";

const INCONNU: Availability = { level: "unknown", available: null };

/**
 * Disponibilité réelle, lue sur l'API Stock via le BFF. Chargée APRÈS la fiche
 * produit (appel séparé) : le prix et la description s'affichent tout de suite,
 * sans attendre un second service.
 */
export function useAvailability(productId: number): UseAvailabilityResult {
  const [availability, setAvailability] = useState<Availability>(INCONNU);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controleur = new AbortController();
    let vivant = true;

    setLoading(true);
    fetchAvailability(productId, controleur.signal)
      .then((a) => {
        if (vivant) setAvailability(a);
      })
      .catch(() => {
        if (vivant) setAvailability(INCONNU);
      })
      .finally(() => {
        if (vivant) setLoading(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, [productId]);

  return { availability, loading };
}
