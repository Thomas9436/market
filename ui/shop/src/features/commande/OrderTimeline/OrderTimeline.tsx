"use client";

import { ETAPES, LIBELLE_STATUT, etapeAtteinte } from "@/utils/orderStatus";
import * as styles from "./OrderTimeline.styles";
import type { OrderTimelineProps } from "./OrderTimeline.types";

function dateCourte(iso?: string): string | undefined {
  if (!iso) return undefined;
  const quand = new Date(iso);
  if (Number.isNaN(quand.getTime())) return undefined;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" }).format(quand);
}

/**
 * Où en est la commande, en cinq étapes.
 *
 * Deux partis pris :
 *  - les états `PENDING` et `STOCK_RESERVED` sont une SEULE étape : le client
 *    n'a pas à connaître le découpage interne de la saga ;
 *  - une commande refusée ou annulée n'affiche pas un parcours à moitié gris,
 *    mais une phrase qui dit ce qui s'est passé. Laisser des étapes « à venir »
 *    sur une commande morte ferait attendre une suite qui ne viendra pas.
 */
export function OrderTimeline({ status, createdAt }: OrderTimelineProps): React.JSX.Element {
  const atteinte = etapeAtteinte(status);

  if (atteinte < 0) {
    return (
      <p css={styles.interrompu} role="status">
        Parcours interrompu — {LIBELLE_STATUT[status].toLowerCase()}. Le stock réservé a été rendu.
      </p>
    );
  }

  const passeeLe = dateCourte(createdAt);

  return (
    <ol css={styles.root} aria-label="Avancement de la commande">
      {ETAPES.map((etape, index) => {
        const franchie = index <= atteinte;
        const courante = index === atteinte;
        return (
          <li
            key={etape.cle}
            css={styles.etape}
            aria-current={courante ? "step" : undefined}
          >
            <span css={styles.barre(franchie, courante)} aria-hidden />
            <span>
              <p css={styles.libelle(franchie, courante)}>{etape.libelle}</p>
              {index === 0 && passeeLe ? <p css={styles.quand}>{passeeLe}</p> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
