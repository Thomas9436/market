"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import type { CheckoutValues } from "@/features/commande/CheckoutForm";
import { createOrder } from "@/services/shopApi";
import { useCart } from "./useCart";
import type { UseCheckoutResult } from "./useCheckout.types";

/** Clé d'idempotence : stable tant que la page n'est pas rechargée. */
function nouvelleCle(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `shop-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Passe la commande puis emmène le client sur son suivi.
 *
 * Deux choses méritent l'attention ici :
 *
 * 1. **La clé d'idempotence est créée une fois** et réutilisée à chaque essai.
 *    Si le réseau coupe après que la plateforme a enregistré la commande, le
 *    réessai renvoie la MÊME commande au lieu d'en créer une deuxième. C'est
 *    l'idempotence d'`orders-service`, vue du client.
 * 2. **Le panier n'est vidé qu'après une réponse de la plateforme.** Une
 *    commande refusée (paiement > 200 €, stock insuffisant) laisse le panier
 *    intact : le client peut corriger plutôt que tout ressaisir.
 */
export function useCheckout(): UseCheckoutResult {
  const router = useRouter();
  const { lignes, vider } = useCart();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const cle = useRef<string>(nouvelleCle());

  const commander = useCallback(
    (valeurs: CheckoutValues): void => {
      if (submitting || lignes.length === 0) return;
      setSubmitting(true);
      setError(undefined);

      createOrder(
        {
          shippingCity: valeurs.shippingCity || undefined,
          shippingRegion: valeurs.shippingRegion || undefined,
          items: lignes.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        },
        cle.current,
      )
        .then((commande) => {
          vider();
          router.push(`/commande/${commande.orderRef}`);
        })
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "La commande n'a pas pu être passée.");
          setSubmitting(false);
        });
    },
    [lignes, router, submitting, vider],
  );

  return { commander, submitting, error };
}
