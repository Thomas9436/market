"use client";

import NextLink from "next/link";
import { formatPriceCents } from "@/utils/price";
import { MAX_PAR_LIGNE } from "@/utils/panier";
import * as styles from "./CartTable.styles";
import type { CartTableProps } from "./CartTable.types";

/**
 * Lignes du panier. UI pure : c'est la page qui détient l'état, ce composant
 * ne fait que l'afficher et remonter les intentions.
 *
 * Le prix affiché est celui vu à l'ajout. Le prix qui engage reste celui que
 * le Catalogue donne au moment de la commande — c'est dit à l'écran plutôt que
 * laissé à la surprise d'un total différent sur la facture.
 */
export function CartTable({
  lignes,
  onChangeQuantite,
  onRetirer,
}: CartTableProps): React.JSX.Element {
  return (
    <ul css={styles.liste}>
      {lignes.map((l) => (
        <li key={l.productId} css={styles.ligne}>
          <div css={styles.identite}>
            <p css={styles.nom}>
              <NextLink href={`/produit/${l.productId}`}>{l.name}</NextLink>
            </p>
            <p css={styles.marque}>
              {l.brand} · réf. {l.sku}
            </p>
            <p css={styles.unitaire}>{formatPriceCents(l.priceCents, l.currency)} l&apos;unité</p>
          </div>

          <div css={styles.compteur}>
            <button
              type="button"
              css={styles.pas}
              onClick={() => onChangeQuantite(l.productId, l.quantity - 1)}
              disabled={l.quantity <= 1}
              aria-label={`Diminuer la quantité de ${l.name}`}
            >
              −
            </button>
            <span css={styles.quantite} aria-live="polite">
              {l.quantity}
            </span>
            <button
              type="button"
              css={styles.pas}
              onClick={() => onChangeQuantite(l.productId, l.quantity + 1)}
              disabled={l.quantity >= MAX_PAR_LIGNE}
              aria-label={`Augmenter la quantité de ${l.name}`}
            >
              +
            </button>
          </div>

          <div css={styles.montant}>
            <p css={styles.total}>
              {formatPriceCents(l.priceCents * l.quantity, l.currency)}
            </p>
            <button
              type="button"
              css={styles.retirer}
              onClick={() => onRetirer(l.productId)}
              aria-label={`Retirer ${l.name} du panier`}
            >
              Retirer
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
