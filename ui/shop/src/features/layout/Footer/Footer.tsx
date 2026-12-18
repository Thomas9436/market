"use client";

import * as styles from "./Footer.styles";
import type { FooterProps } from "./Footer.types";

/**
 * Pied de page. Les rubriques sont du texte, PAS des liens : promettre
 * « Livraison » ou « Retours » par un lien mort serait pire que de ne rien
 * mettre. Le seul chiffre affiché est réel (le catalogue), jamais inventé —
 * c'est la règle du projet.
 */
export function Footer({ productCount }: FooterProps): React.JSX.Element {
  return (
    <footer css={styles.root}>
      <div css={styles.inner}>
        <div>
          <p css={styles.brand}>Market</p>
          <p css={styles.pitch}>
            Boutique de démonstration du projet Market. Le catalogue, les prix et les
            disponibilités viennent des vraies bases de la plateforme, à travers la gateway.
          </p>
        </div>

        <div>
          <p css={styles.columnTitle}>Catalogue</p>
          <ul css={styles.list}>
            <li>{productCount !== undefined ? `${productCount} références` : "Références"}</li>
            <li>Audio, accessoires, maison</li>
            <li>Prix en euros, TVA incluse</li>
          </ul>
        </div>

        <div>
          <p css={styles.columnTitle}>Votre commande</p>
          <ul css={styles.list}>
            <li>Panier conservé sur cet appareil</li>
            <li>Connexion demandée au paiement</li>
            <li>Suivi par référence de commande</li>
          </ul>
        </div>
      </div>

      <div css={styles.legal}>
        <span>Market — projet étudiant, enseigne fictive.</span>
        <span>Aucune donnée affichée n'est écrite à la main.</span>
      </div>
    </footer>
  );
}
