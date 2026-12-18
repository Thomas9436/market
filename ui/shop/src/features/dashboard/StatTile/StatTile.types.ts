export interface StatTileProps {
  libelle: string;
  /** Valeur déjà formatée (le composant n'invente aucune unité). */
  valeur: string;
  /** Précision sous la valeur : d'où elle vient, ou à quoi la comparer. */
  detail?: string;
  /** Met la tuile en avant quand la valeur mérite un regard. */
  ton?: "neutre" | "alerte" | "critique";
}
