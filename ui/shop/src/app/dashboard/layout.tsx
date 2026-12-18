import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DashboardShell } from "@/features/dashboard/DashboardShell";
import { profil } from "@/services/session.server";

export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s · Dashboard Market" },
  description: "Tableau de bord data de Market : chiffres issus des bases, des API et de Kafka.",
};

// Le profil est relu à chaque navigation : un jeton expiré doit ramener à la
// connexion, pas servir une page depuis un cache.
export const dynamic = "force-dynamic";

/**
 * Enveloppe des cinq onglets, **côté serveur**.
 *
 * Le profil est lu avec le jeton du cookie `httpOnly` (`GET /v1/me` à travers
 * la gateway). Deux conséquences :
 *
 *  - un visiteur non connecté est renvoyé vers `/connexion` sans que la page du
 *    dashboard soit jamais construite ;
 *  - la liste des onglets vient d'`allowedTabs`, c'est-à-dire de la matrice RBAC
 *    du serveur. L'interface ne déduit rien des rôles.
 *
 * Ce n'est pas pour autant le contrôle d'accès : forcer l'URL d'un onglet non
 * autorisé affiche bien l'écran, et chaque appel de données revient en **403**.
 *
 * Ce fichier n'importe aucun style : `@emotion/react` crée un contexte React et
 * ne peut donc pas être évalué dans un composant serveur. Tout le visuel est
 * dans `DashboardShell`.
 */
export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}): Promise<React.JSX.Element> {
  const moi = await profil();
  if (!moi) redirect("/connexion");
  return <DashboardShell moi={moi}>{children}</DashboardShell>;
}
