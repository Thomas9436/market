"use client";

import NextLink from "next/link";
import { usePathname } from "next/navigation";
import * as styles from "./DashboardNav.styles";
import type { DashboardNavProps, OngletDashboard } from "./DashboardNav.types";

/**
 * Les cinq onglets du sujet, dans l'ordre du cahier des charges.
 * Les chemins sont en français comme le reste des URL de la boutique
 * (`/panier`, `/commande/...`), les noms d'onglets restent ceux du contrat.
 */
export const ONGLETS: OngletDashboard[] = [
  { nom: "overview", libelle: "Vue d'ensemble", href: "/dashboard" },
  { nom: "orders", libelle: "Commandes", href: "/dashboard/commandes" },
  { nom: "catalog", libelle: "Catalogue", href: "/dashboard/catalogue" },
  { nom: "logistics", libelle: "Logistique", href: "/dashboard/logistique" },
  { nom: "observability", libelle: "Observabilité", href: "/dashboard/observabilite" },
];

/**
 * Barre d'onglets. Elle n'affiche que les onglets que le **serveur** autorise
 * (`GET /v1/me` → `allowedTabs`). Ouvrir l'URL d'un onglet masqué reste
 * possible — et c'est voulu : l'écran s'affiche, et les appels de données
 * reviennent en **403**. Le contrôle est là, pas dans cette liste.
 */
export function DashboardNav({ onglets }: DashboardNavProps): React.JSX.Element {
  const chemin = usePathname();

  return (
    <nav css={styles.barre} aria-label="Onglets du dashboard">
      {ONGLETS.filter((onglet) => onglets.includes(onglet.nom)).map((onglet) => {
        // `/dashboard` est aussi le préfixe des autres : l'onglet « Vue
        // d'ensemble » ne doit s'allumer que sur une égalité exacte.
        const actif =
          onglet.href === "/dashboard" ? chemin === "/dashboard" : chemin.startsWith(onglet.href);
        return (
          <NextLink
            key={onglet.nom}
            href={onglet.href}
            css={styles.onglet(actif)}
            aria-current={actif ? "page" : undefined}
          >
            {onglet.libelle}
          </NextLink>
        );
      })}
    </nav>
  );
}
