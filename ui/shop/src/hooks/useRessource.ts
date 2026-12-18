"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  ErreurRessource,
  UseRessourceOptions,
  UseRessourceResult,
} from "./useRessource.types";

/**
 * Lecture d'une ressource du dashboard par le BFF (`/api/dashboard/...`).
 *
 * Le **code HTTP est conservé tel quel**, et c'est le point important : un 403
 * ne doit pas devenir un écran vide. Le jury vient vérifier que le refus est
 * rendu par le serveur ; l'écran doit donc le montrer, pas le gommer. Même
 * chose pour le 503 d'un relevé pas encore publié — un graphique à plat
 * ressemble à une mesure, une erreur non.
 *
 * Avec `rafraichirToutesLesMs`, la ressource est relue périodiquement : c'est
 * ce qui rend visible à l'écran le travail des flux Spark en continu, sans
 * que personne ne recharge la page pendant la démonstration.
 */
export function useRessource<T>(
  url: string,
  options: UseRessourceOptions = {},
): UseRessourceResult<T> {
  const { rafraichirToutesLesMs } = options;
  const [donnees, setDonnees] = useState<T | undefined>(undefined);
  const [erreur, setErreur] = useState<ErreurRessource | undefined>(undefined);
  const [chargement, setChargement] = useState(true);
  const [tour, setTour] = useState(0);
  // Une relecture périodique ne remet pas l'écran en « chargement ».
  const [silencieux, setSilencieux] = useState(false);

  const recharger = useCallback(() => {
    setSilencieux(false);
    setTour((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!rafraichirToutesLesMs) return undefined;
    const minuterie = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      setSilencieux(true);
      setTour((n) => n + 1);
    }, rafraichirToutesLesMs);
    return () => clearInterval(minuterie);
  }, [rafraichirToutesLesMs]);

  useEffect(() => {
    const controleur = new AbortController();
    let vivant = true;
    if (!silencieux) setChargement(true);

    fetch(url, { signal: controleur.signal, headers: { accept: "application/json" } })
      .then(async (res) => {
        const corps = (await res.json().catch(() => undefined)) as
          | (T & { detail?: string; message?: string })
          | undefined;
        if (!vivant) return;
        if (res.ok) {
          setDonnees(corps as T);
          setErreur(undefined);
          return;
        }
        setDonnees(undefined);
        setErreur({
          status: res.status,
          // `detail` : format problem+json (RFC 9457) des services ;
          // `message` : messages propres au BFF de la boutique.
          message: corps?.detail ?? corps?.message ?? `Requête refusée (${res.status}).`,
        });
      })
      .catch((err: unknown) => {
        if (!vivant || (err as Error).name === "AbortError") return;
        setDonnees(undefined);
        setErreur({ status: 0, message: "Serveur injoignable." });
      })
      .finally(() => {
        if (vivant) setChargement(false);
      });

    return () => {
      vivant = false;
      controleur.abort();
    };
    // `silencieux` est lu, pas suivi : seul un nouveau tour relance la lecture.
  }, [url, tour]);

  return { donnees, erreur, chargement, recharger };
}
