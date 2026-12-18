"use client";

import { Button, Skeleton } from "@/design-system";
import * as styles from "./EtatRessource.styles";
import type { EtatRessourceProps } from "./EtatRessource.types";

/**
 * Ce qu'on affiche quand la donnée n'est pas (encore) là. Le code HTTP est
 * montré **tel quel**, avec ce qu'il veut dire :
 *
 *  - **403** : le serveur a refusé, parce que le rôle connecté n'y a pas droit.
 *    C'est exactement ce que le sujet demande de démontrer. Afficher un écran
 *    vide ici masquerait le contrôle d'accès au lieu de le prouver.
 *  - **503** : le relevé n'a pas encore été publié par le job Spark. Un zéro
 *    serait pris pour une mesure ; l'erreur dit quelle commande lancer.
 *  - **401** : la session a expiré (le jeton dure 15 minutes).
 */
export function EtatRessource({
  chargement,
  erreur,
  recharger,
}: EtatRessourceProps): React.JSX.Element | null {
  if (chargement) {
    return (
      <div css={styles.attente} aria-busy="true" aria-live="polite">
        <Skeleton variant="text" width="60%" />
        <Skeleton variant="text" width="85%" />
        <Skeleton variant="text" width="40%" />
      </div>
    );
  }
  if (!erreur) return null;

  const grave = erreur.status === 403 || erreur.status === 0;
  const precisions: Record<number, React.JSX.Element> = {
    401: <>Session expirée ou absente. Reconnectez-vous : le jeton dure 15 minutes.</>,
    403: (
      <>
        Refus rendu par le <strong>serveur</strong>, pas par cet écran : votre rôle ne
        donne pas accès à cette donnée. Masquer un onglet n&apos;est jamais le contrôle.
      </>
    ),
    503: (
      <>
        Le relevé n&apos;a pas encore été publié dans la zone <code>consumption</code>.
        L&apos;API répond 503 au lieu d&apos;afficher des zéros qui passeraient pour une
        mesure.
      </>
    ),
    0: <>Le serveur de la boutique n&apos;a pas répondu. La plateforme est-elle démarrée ?</>,
  };

  return (
    <div css={styles.bloc(grave)} role="alert">
      <span css={styles.code}>
        {erreur.status === 0 ? "Réseau" : `HTTP ${erreur.status}`}
      </span>
      <p css={styles.texte}>{erreur.message}</p>
      {precisions[erreur.status] ? (
        <p css={styles.precision}>{precisions[erreur.status]}</p>
      ) : null}
      {recharger ? (
        <Button variant="ghost" onClick={recharger}>
          Réessayer
        </Button>
      ) : null}
    </div>
  );
}
