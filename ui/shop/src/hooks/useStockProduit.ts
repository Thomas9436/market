"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  LigneStock,
  MotifAjustement,
  ProblemeStock,
  StockProduit,
  UseStockProduitResult,
} from "./useStockProduit.types";

async function lireProbleme(res: Response): Promise<ProblemeStock> {
  const corps = (await res.json().catch(() => ({}))) as { detail?: string; message?: string };
  return { status: res.status, message: corps.detail ?? corps.message ?? `Refusé (${res.status}).` };
}

/**
 * Onglet Logistique : stock d'UN produit, entrepôt par entrepôt, et son
 * ajustement — par l'API Stock, à travers le BFF (`/api/dashboard/stock/{id}`).
 *
 * Chaque ajustement envoie la `version` de la ligne affichée (verrou optimiste).
 * Si une commande a bougé la ligne entre-temps, le Stock répond 412 : le hook
 * relit alors le stock et le dit, au lieu d'écraser une valeur jamais vue.
 *
 * Aucun filtrage de rôle ici : un `analyst` voit le formulaire et reçoit le 403
 * du Stock lui-même.
 */
export function useStockProduit(productId: number | undefined): UseStockProduitResult {
  const [stock, setStock] = useState<StockProduit | undefined>();
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<ProblemeStock | undefined>();
  const [succes, setSucces] = useState<string | undefined>();
  const [envoi, setEnvoi] = useState(false);
  const [tour, setTour] = useState(0);

  useEffect(() => {
    if (!productId) {
      setStock(undefined);
      return;
    }
    let vivant = true;
    setChargement(true);
    fetch(`/api/dashboard/stock/${productId}`, { headers: { accept: "application/json" } })
      .then(async (res) => {
        if (!res.ok) throw await lireProbleme(res);
        return (await res.json()) as StockProduit;
      })
      .then((donnees) => {
        if (!vivant) return;
        setStock(donnees);
        // Une lecture réussie n'efface que l'erreur d'une lecture précédente :
        // le refus d'un ajustement (403, 412…) reste affiché après la relecture
        // qui le suit, sinon il disparaîtrait avant d'avoir été lu.
        setErreur((precedente) => (precedente?.lecture ? undefined : precedente));
      })
      .catch((err: ProblemeStock) => {
        if (!vivant) return;
        setStock(undefined);
        setErreur({ ...err, lecture: true });
      })
      .finally(() => {
        if (vivant) setChargement(false);
      });
    return () => {
      vivant = false;
    };
  }, [productId, tour]);

  useEffect(() => {
    setSucces(undefined);
    setErreur(undefined);
  }, [productId]);

  const ajuster = useCallback(
    async (ligne: LigneStock, nouvelleQuantite: number, motif: MotifAjustement) => {
      if (!productId) return;
      setEnvoi(true);
      setErreur(undefined);
      setSucces(undefined);
      try {
        const res = await fetch(`/api/dashboard/stock/${productId}`, {
          method: "PUT",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            warehouseId: ligne.warehouseId,
            quantity: nouvelleQuantite,
            version: ligne.version,
            reason: motif,
          }),
        });
        if (!res.ok) throw await lireProbleme(res);
        setSucces(
          `Entrepôt ${ligne.warehouseId} : ${ligne.quantity} → ${nouvelleQuantite} unités. ` +
            "Mouvement publié sur Kafka (market.stock.events) : alertes et remplissage suivent au prochain relevé.",
        );
      } catch (err) {
        const probleme = err as ProblemeStock;
        setErreur(
          probleme.status === 412
            ? { status: 412, message: "La ligne a changé entre-temps (une commande, sans doute) : stock relu, recommencez." }
            : probleme,
        );
      } finally {
        setEnvoi(false);
        setTour((n) => n + 1);
      }
    },
    [productId],
  );

  return useMemo(
    () => ({ stock, chargement, erreur, succes, envoi, ajuster }),
    [stock, chargement, erreur, succes, envoi, ajuster],
  );
}
