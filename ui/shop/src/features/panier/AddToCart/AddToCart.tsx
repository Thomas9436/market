"use client";

import NextLink from "next/link";
import { useState } from "react";
import { Button } from "@/design-system";
import { useCart } from "@/hooks/useCart";
import { MAX_ARTICLES, MAX_LIGNES, MAX_PAR_LIGNE } from "@/utils/panier";
import * as styles from "./AddToCart.styles";
import type { AddToCartProps } from "./AddToCart.types";

const REFUS: Record<string, string> = {
  lignes: `Votre panier contient déjà ${MAX_LIGNES} produits différents, le maximum par commande.`,
  articles: `Votre panier atteint ${MAX_ARTICLES} articles, le maximum par commande.`,
};

/**
 * Compteur de quantité + ajout au panier.
 *
 * Le plafond vient du stock réellement disponible quand on le connaît, sinon
 * de la limite du contrat : on ne laisse pas un client commander dix unités
 * d'un produit qui n'en a que deux pour lui annoncer l'échec après coup.
 */
export function AddToCart({
  product,
  soldOut = false,
  available = null,
}: AddToCartProps): React.JSX.Element {
  const { ajouter } = useCart();
  const [quantite, setQuantite] = useState(1);
  const [refus, setRefus] = useState<string | undefined>(undefined);
  const [ajoute, setAjoute] = useState(false);

  const plafond = Math.max(
    1,
    Math.min(MAX_PAR_LIGNE, available === null ? MAX_PAR_LIGNE : available),
  );

  const changer = (delta: number): void => {
    setQuantite((q) => Math.max(1, Math.min(plafond, q + delta)));
    setAjoute(false);
    setRefus(undefined);
  };

  const valider = (): void => {
    const raison = ajouter(product, quantite);
    if (raison) {
      setRefus(REFUS[raison]);
      setAjoute(false);
      return;
    }
    setRefus(undefined);
    setAjoute(true);
  };

  if (soldOut) {
    return (
      <div css={styles.root}>
        <Button block disabled>
          Produit épuisé
        </Button>
        <p css={styles.message}>Ce produit n&apos;est plus disponible en entrepôt.</p>
      </div>
    );
  }

  return (
    <div css={styles.root}>
      <div css={styles.ligne}>
        <div css={styles.compteur}>
          <button
            type="button"
            css={styles.pas}
            onClick={() => changer(-1)}
            disabled={quantite <= 1}
            aria-label="Diminuer la quantité"
          >
            −
          </button>
          {/* aria-live : au clavier, la nouvelle quantité est annoncée sans
              que le focus quitte le bouton. */}
          <span css={styles.valeur} aria-live="polite">
            {quantite}
          </span>
          <button
            type="button"
            css={styles.pas}
            onClick={() => changer(1)}
            disabled={quantite >= plafond}
            aria-label="Augmenter la quantité"
          >
            +
          </button>
        </div>

        <Button block onClick={valider}>
          Ajouter au panier
        </Button>
      </div>

      {refus ? (
        <p css={styles.alerte} role="alert">
          {refus}
        </p>
      ) : ajoute ? (
        <p css={styles.confirmation} role="status">
          Ajouté au panier. <NextLink href="/panier">Voir le panier</NextLink>
        </p>
      ) : available !== null && quantite >= plafond ? (
        <p css={styles.message}>
          {plafond === 1 ? "Dernière pièce disponible." : `${plafond} pièces disponibles.`}
        </p>
      ) : null}
    </div>
  );
}
