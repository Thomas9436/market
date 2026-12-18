"use client";

import NextLink from "next/link";
import { Button } from "@/design-system";
import { CheckoutForm } from "@/features/commande/CheckoutForm";
import { CartTable } from "@/features/panier/CartTable";
import { useCart } from "@/hooks/useCart";
import { useCheckout } from "@/hooks/useCheckout";
import { useSession } from "@/hooks/useSession";
import { MAX_ARTICLES } from "@/utils/panier";
import { formatPriceCents } from "@/utils/price";
import * as styles from "./page.styles";

export default function PanierPage(): React.JSX.Element {
  const { lignes, articles, totalCents, pret, changerQuantite, retirer } = useCart();
  const { commander, submitting, error } = useCheckout();
  // Qui commande : la personne connectée, et personne d'autre (ADR-015). Le
  // panier reste visible pour un visiteur — c'est le PASSAGE EN CAISSE qui
  // demande un compte, pas la lecture du catalogue.
  const { moi, pret: sessionPrete, connecte } = useSession();

  // `pret` évite le clignotement « panier vide » le temps que le panier
  // enregistré soit relu après l'hydratation.
  if (!pret) {
    return (
      <main css={styles.main} id="contenu">
        <h1 css={styles.titre}>Votre panier</h1>
        <p css={styles.videTexte} role="status" aria-busy="true">
          Chargement du panier…
        </p>
      </main>
    );
  }

  if (lignes.length === 0) {
    return (
      <main css={styles.main} id="contenu">
        {/* Le titre fait partie du bloc centré : à gauche tout seul au-dessus
            d'un texte centré, il avait l'air d'appartenir à une autre page. */}
        <div css={styles.vide}>
          <h1 css={styles.titre}>Votre panier est vide</h1>
          <p css={styles.videTexte}>
            Les prix et les disponibilités du catalogue viennent des bases de la plateforme :
            ce que vous ajoutez ici est réellement en entrepôt.
          </p>
          <Button component={NextLink} href="/">
            Parcourir le catalogue
          </Button>
        </div>
      </main>
    );
  }

  const devise = lignes[0]?.currency ?? "EUR";

  return (
    <main css={styles.main} id="contenu">
      <h1 css={styles.titre}>Votre panier</h1>

      <div css={styles.layout}>
        <section aria-label="Articles du panier">
          <CartTable lignes={lignes} onChangeQuantite={changerQuantite} onRetirer={retirer} />
        </section>

        <section css={styles.recapitulatif} aria-label="Récapitulatif et commande">
          <div css={styles.totaux}>
            <p css={styles.ligneTotal}>
              <span>
                {articles} article{articles > 1 ? "s" : ""} · {lignes.length} produit
                {lignes.length > 1 ? "s" : ""}
              </span>
              <strong>{formatPriceCents(totalCents, devise)}</strong>
            </p>
            <p css={styles.ligneTotal}>
              <span>Livraison</span>
              <strong>Offerte</strong>
            </p>
            {articles >= MAX_ARTICLES ? (
              <p css={styles.ligneTotal}>
                <span>Maximum de {MAX_ARTICLES} articles par commande atteint.</span>
              </p>
            ) : null}
          </div>

          <p css={styles.grandTotal}>
            <span>Total</span>
            <strong>{formatPriceCents(totalCents, devise)}</strong>
          </p>

          {!sessionPrete ? (
            <p css={styles.videTexte} role="status" aria-busy="true">
              Vérification de votre session…
            </p>
          ) : connecte ? (
            <CheckoutForm
              totalCents={totalCents}
              currency={devise}
              onSubmit={commander}
              submitting={submitting}
              errorMessage={error}
              acheteur={moi?.fullName ?? moi?.email ?? undefined}
            />
          ) : (
            <div css={styles.connexion}>
              <p css={styles.videTexte}>
                Connectez-vous pour commander. Votre compte suffit : aucune référence client à
                saisir, la plateforme retrouve votre fiche ou la crée à votre premier achat.
              </p>
              <Button component={NextLink} href="/connexion?suite=/panier" block>
                Se connecter pour commander
              </Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
