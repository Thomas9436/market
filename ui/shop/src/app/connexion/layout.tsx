import type { Metadata } from "next";
import type { ReactNode } from "react";

// Les métadonnées doivent être exportées par un fichier SERVEUR. La page, elle,
// est cliente : elle porte un formulaire et des styles Emotion, lesquels ne
// peuvent pas être évalués côté serveur (`@emotion/react` crée un contexte
// React). D'où ce layout minuscule, qui n'existe que pour le titre de l'onglet.
// `force-dynamic` : la page lit `?suite=` avec `useSearchParams()`. Sans cela,
// Next essaie de la pré-rendre au build, où aucune URL n'existe, et le build
// échoue (« Error occurred prerendering page /connexion »).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Connexion",
  description: "Connexion des utilisateurs internes de Market (dashboard data).",
};

export default function ConnexionLayout({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return <>{children}</>;
}
