"use client";

import { useEffect, useState } from "react";
import type { CategoryCount } from "@/services/catalog.types";
import { fetchCategories } from "@/services/shopApi";
import type { UseCategoriesResult } from "./useCategories.types";

/**
 * Rubriques du catalogue. Pas d'état d'erreur exposé : les filtres sont un
 * confort. S'ils ne chargent pas, la liste reste vide et la barre de filtres
 * disparaît — la grille produit, elle, s'affiche quand même.
 */
export function useCategories(): UseCategoriesResult {
  const [categories, setCategories] = useState<CategoryCount[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controleur = new AbortController();
    let vivant = true;

    fetchCategories(controleur.signal)
      .then((items) => {
        if (vivant) setCategories(items);
      })
      .catch(() => {
        if (vivant) setCategories([]);
      })
      .finally(() => {
        if (vivant) setLoading(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, []);

  return { categories, loading };
}
