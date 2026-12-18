"use client";

import { useSearchParams } from "next/navigation";
import { LoginForm } from "@/features/auth/LoginForm";
import * as styles from "./page.styles";

/**
 * Une seule connexion pour tout le site (ADR-011) : le dashboard **et** le
 * passage en caisse.
 *
 * `?suite=` dit où revenir après la connexion. La valeur est filtrée : seul un
 * chemin interne commençant par `/` est accepté, sinon la page deviendrait une
 * redirection ouverte vers n'importe quel site.
 */
function destination(brut: string | null): string {
  if (!brut || !brut.startsWith("/") || brut.startsWith("//")) return "/dashboard";
  return brut;
}

export default function ConnexionPage(): React.JSX.Element {
  const suite = destination(useSearchParams().get("suite"));
  const pourCommander = suite.startsWith("/panier");

  return (
    <main css={styles.main} id="contenu">
      <h1 css={styles.titre}>Connexion</h1>
      <p css={styles.intro}>
        {pourCommander
          ? "Connectez-vous pour passer commande : votre compte identifie l'acheteur, aucune référence client n'est demandée."
          : "Accès au dashboard data. Les onglets visibles dépendent de votre rôle, et chaque appel est revérifié côté serveur."}
      </p>
      <LoginForm redirection={suite} />
    </main>
  );
}
