"use client";

import { DashboardNav } from "@/features/dashboard/DashboardNav";
import * as styles from "./DashboardShell.styles";
import type { DashboardShellProps } from "./DashboardShell.types";

/**
 * Coquille visuelle des cinq onglets : titre, identité, barre d'onglets.
 *
 * Elle est **cliente** (la barre d'onglets a besoin du chemin courant, et les
 * styles Emotion ne s'évaluent pas côté serveur), mais elle ne décide rien :
 * le profil et la liste des onglets lui sont donnés par le layout, qui les a
 * lus sur le serveur avec le jeton du cookie.
 */
export function DashboardShell({ moi, children }: DashboardShellProps): React.JSX.Element {
  if (moi.allowedTabs.length === 0) {
    // Cas réel : le compte technique `svc-shop` (`service_account`) n'a droit à
    // aucun onglet. On le dit, au lieu d'afficher un dashboard sans onglet.
    return (
      <main css={styles.page} id="contenu">
        <h1 css={styles.titre}>Dashboard</h1>
        <p css={styles.identite}>
          Le rôle {moi.roles.join(", ")} ne donne accès à aucun onglet du dashboard.
        </p>
      </main>
    );
  }

  return (
    <main css={styles.page} id="contenu">
      <div css={styles.entete}>
        <h1 css={styles.titre}>Dashboard</h1>
        <p css={styles.identite}>
          {moi.fullName ?? moi.email} — rôle{moi.roles.length > 1 ? "s" : ""}{" "}
          {moi.roles.join(", ")}
        </p>
      </div>
      <DashboardNav onglets={moi.allowedTabs} />
      <div css={styles.contenu}>{children}</div>
    </main>
  );
}
