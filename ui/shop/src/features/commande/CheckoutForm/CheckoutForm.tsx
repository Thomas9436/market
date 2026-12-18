"use client";

import { useState, type FormEvent } from "react";
import { Button, Input } from "@/design-system";
import { formatPriceCents } from "@/utils/price";
import * as styles from "./CheckoutForm.styles";
import type { CheckoutFormProps, CheckoutValues } from "./CheckoutForm.types";

/**
 * Passage de commande.
 *
 * Il n'y a **rien à saisir sur l'identité** : la personne connectée est
 * l'acheteuse, et son courriel est lu dans la session côté serveur (ADR-015).
 * L'écran demandait avant une « référence client » au format `CUS-0000001` :
 * une référence que personne n'a, et qui laissait surtout commander au nom de
 * quelqu'un d'autre en la devinant.
 *
 * La **région** n'est pas cosmétique : le Stock s'en sert pour choisir
 * l'entrepôt qui réserve (`preferredRegion`).
 */
export function CheckoutForm({
  totalCents,
  currency,
  onSubmit,
  submitting = false,
  errorMessage,
  acheteur,
}: CheckoutFormProps): React.JSX.Element {
  const [valeurs, setValeurs] = useState<CheckoutValues>({
    shippingCity: "",
    shippingRegion: "",
  });

  const changer = (champ: keyof CheckoutValues, valeur: string): void => {
    setValeurs((v) => ({ ...v, [champ]: valeur }));
  };

  const envoyer = (evenement: FormEvent<HTMLFormElement>): void => {
    evenement.preventDefault();
    onSubmit({
      shippingCity: valeurs.shippingCity.trim(),
      shippingRegion: valeurs.shippingRegion.trim(),
    });
  };

  return (
    <form css={styles.form} onSubmit={envoyer} noValidate>
      {acheteur ? (
        <p css={styles.avertissement}>
          Commande passée au nom de <strong>{acheteur}</strong>. Votre compte est le seul
          identifiant demandé : la plateforme retrouve votre fiche client, ou la crée à votre
          premier achat.
        </p>
      ) : null}

      <div css={styles.duo}>
        <Input
          label="Ville de livraison"
          value={valeurs.shippingCity}
          onChange={(e) => changer("shippingCity", e.target.value)}
          autoComplete="address-level2"
          slotProps={{ htmlInput: { maxLength: 80 } }}
        />
        <Input
          label="Région de livraison"
          value={valeurs.shippingRegion}
          onChange={(e) => changer("shippingRegion", e.target.value)}
          hint="Sert à choisir l'entrepôt le plus proche."
          autoComplete="address-level1"
          slotProps={{ htmlInput: { maxLength: 60 } }}
        />
      </div>

      {errorMessage ? (
        <p css={styles.erreur} role="alert">
          {errorMessage}
        </p>
      ) : null}

      <Button type="submit" block loading={submitting}>
        Commander · {formatPriceCents(totalCents, currency)}
      </Button>
    </form>
  );
}
