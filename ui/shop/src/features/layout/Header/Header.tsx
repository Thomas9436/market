"use client";

import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AccountMenu } from "@/features/auth/AccountMenu";
import { CartLink } from "@/features/panier/CartLink";
import { useSession } from "@/hooks/useSession";
import { IconeFermer, IconeMenu } from "./icons";
import * as styles from "./Header.styles";

interface Lien {
  href: string;
  libelle: string;
  /** Actif aussi sur les sous-pages (`/dashboard/logistique`). */
  prefixe?: boolean;
}

// « Nouveautés » pointait vers une ancre qui n'existait pas, et s'affichait
// actif en même temps que « Catalogue » : retiré.
const LIENS_PUBLICS: Lien[] = [{ href: "/", libelle: "Catalogue" }];

/**
 * En-tête du site.
 *
 * Trois zones, et c'est volontaire : la marque à gauche, la navigation au
 * milieu avec l'onglet courant SOULIGNÉ, le compte et le panier à droite.
 * Avant, tout était collé à droite en texte gris et rien ne disait sur quelle
 * page on se trouvait.
 *
 * Le lien « Dashboard » n'apparaît que si le serveur a autorisé au moins un
 * onglet (`allowedTabs` de `GET /v1/me`). Ce n'est pas le contrôle d'accès —
 * une URL forcée reçoit un 403 du service — c'est de la courtoisie.
 */
export function Header(): React.JSX.Element {
  const chemin = usePathname();
  const { connecte, onglets } = useSession();
  const [menuOuvert, setMenuOuvert] = useState(false);

  // Une navigation referme le menu mobile : sans cela, il reste ouvert
  // par-dessus la page qu'on vient de demander.
  useEffect(() => setMenuOuvert(false), [chemin]);

  const liens: Lien[] = [
    ...LIENS_PUBLICS,
    ...(onglets.length > 0
      ? [{ href: "/dashboard", libelle: "Dashboard", prefixe: true } as Lien]
      : []),
    ...(connecte ? [{ href: "/compte", libelle: "Mon compte", prefixe: true } as Lien] : []),
  ];

  const estActif = (lien: Lien): boolean => {
    const cible = lien.href.split("#")[0] ?? "/";
    if (lien.prefixe) return chemin === cible || chemin.startsWith(`${cible}/`);
    return chemin === cible;
  };

  return (
    <header css={styles.root}>
      <a href="#contenu" css={styles.skipLink}>
        Aller au contenu
      </a>
      <div css={styles.bar}>
        <NextLink href="/" css={styles.brand} aria-label="Market, retour à l'accueil">
          Market
        </NextLink>

        <nav css={styles.nav} aria-label="Navigation principale">
          {liens.map((lien) => (
            <NextLink
              key={lien.href}
              href={lien.href}
              css={styles.navLink(estActif(lien))}
              aria-current={estActif(lien) ? "page" : undefined}
            >
              {lien.libelle}
            </NextLink>
          ))}
        </nav>

        <div css={styles.actions}>
          <AccountMenu />
          <CartLink />
          <button
            type="button"
            css={styles.burger}
            aria-label={menuOuvert ? "Fermer le menu" : "Ouvrir le menu"}
            aria-expanded={menuOuvert}
            onClick={() => setMenuOuvert((ouvert) => !ouvert)}
          >
            {menuOuvert ? <IconeFermer /> : <IconeMenu />}
          </button>
        </div>
      </div>

      {menuOuvert ? (
        <nav css={styles.panneauMobile} aria-label="Navigation">
          {liens.map((lien) => (
            <NextLink key={lien.href} href={lien.href} css={styles.lienMobile(estActif(lien))}>
              {lien.libelle}
            </NextLink>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
