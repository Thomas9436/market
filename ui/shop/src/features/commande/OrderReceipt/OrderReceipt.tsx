"use client";

import { formatPriceCents } from "@/utils/price";
import {
  EXPLICATION_STATUT as EXPLICATION,
  LIBELLE_STATUT as LIBELLE,
  RAISON_ECHEC as RAISON,
  tonStatut,
} from "@/utils/orderStatus";
import { OrderTimeline } from "../OrderTimeline";
import * as styles from "./OrderReceipt.styles";
import type { OrderReceiptProps } from "./OrderReceipt.types";
import type { OrderStatus } from "@/services/orders.types";

function apparence(status: OrderStatus): typeof styles.etatOk {
  const ton = tonStatut(status);
  if (ton === "succes") return styles.etatOk;
  if (ton === "attente") return styles.etatAttente;
  return styles.etatEchec;
}

function dateLisible(iso: string): string {
  const quand = new Date(iso);
  if (Number.isNaN(quand.getTime())) return iso;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" }).format(quand);
}

/** Récapitulatif d'une commande : état, lignes, total, livraison. */
export function OrderReceipt({ order }: OrderReceiptProps): React.JSX.Element {
  const raison = order.failureReason ? (RAISON[order.failureReason] ?? order.failureReason) : null;

  return (
    <div css={styles.root}>
      <header css={styles.entete}>
        <h1 css={styles.reference}>Commande {order.orderRef}</h1>
        <p css={[styles.etat, apparence(order.status)]}>{LIBELLE[order.status]}</p>
        <p css={styles.explication}>{EXPLICATION[order.status]}</p>
        {raison ? <p css={styles.explication}>{raison}</p> : null}
        <p css={styles.date}>Passée le {dateLisible(order.createdAt)}</p>
      </header>

      <OrderTimeline status={order.status} createdAt={order.createdAt} />

      <section css={styles.section} aria-label="Articles commandés">
        <h2 css={styles.sousTitre}>Articles</h2>
        <ul css={styles.lignes}>
          {order.items.map((l) => (
            <li key={l.lineNo} css={styles.ligne}>
              <div>
                <p css={styles.ligneNom}>{l.productNameSnapshot}</p>
                <p css={styles.ligneDetail}>
                  {l.quantity} × {formatPriceCents(l.unitPriceCents, order.currency)}
                  {l.warehouseId !== null ? ` · entrepôt ${l.warehouseId}` : ""}
                </p>
              </div>
              <span css={styles.montant}>
                {formatPriceCents(l.lineTotalCents, order.currency)}
              </span>
            </li>
          ))}
        </ul>

        <p css={styles.total}>
          <span>Total</span>
          <strong>{formatPriceCents(order.totalCents, order.currency)}</strong>
        </p>
      </section>

      {order.shippingCity || order.shippingRegion ? (
        <section css={styles.section} aria-label="Livraison">
          <h2 css={styles.sousTitre}>Livraison</h2>
          <p css={styles.livraison}>
            {[order.shippingCity, order.shippingRegion].filter(Boolean).join(" · ")}
          </p>
        </section>
      ) : null}
    </div>
  );
}
