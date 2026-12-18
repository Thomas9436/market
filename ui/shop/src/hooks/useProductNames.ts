"use client";

import { useEffect, useMemo, useState } from "react";
import type { NomsProduits } from "./useProductNames.types";

/**
 * Nomme des produits à partir de leurs identifiants (`/api/products?ids=`).
 *
 * Sert aux alertes de stock : « produit 6 » ne dit rien, « Câble USB-C Orbit
 * Plus » se comprend. Un seul appel pour toute la liste.
 *
 * Si l'appel échoue, le résultat est simplement vide : l'écran se rabat sur
 * l'identifiant. Un nom d'agrément ne doit jamais faire tomber un panneau
 * d'alertes — c'est l'alerte qui compte, pas son étiquette.
 */
export function useProductNames(ids: readonly number[]): NomsProduits {
  // Clé stable : sans cela, un nouveau tableau à chaque rendu relancerait
  // l'appel en boucle.
  const cle = useMemo(() => [...new Set(ids)].sort((a, b) => a - b).join(","), [ids]);
  const [noms, setNoms] = useState<NomsProduits>({});

  useEffect(() => {
    if (cle === "") {
      setNoms({});
      return;
    }
    const controleur = new AbortController();
    let vivant = true;

    fetch(`/api/products?ids=${cle}`, {
      signal: controleur.signal,
      headers: { accept: "application/json" },
    })
      .then((res) => (res.ok ? res.json() : { names: {} }))
      .then((corps: { names?: NomsProduits }) => {
        if (vivant) setNoms(corps.names ?? {});
      })
      .catch(() => {
        if (vivant) setNoms({});
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
  }, [cle]);

  return noms;
}
