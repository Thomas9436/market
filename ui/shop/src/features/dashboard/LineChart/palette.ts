/**
 * Palette catégorielle des courbes (une couleur par ENTITÉ, jamais par rang).
 *
 * Ordre fixe, validé par le script de la compétence dataviz contre les fonds
 * de l'application (#FFFFFF clair, #15181B sombre) : séparation daltonisme
 * ≥ 10 ΔE entre teintes voisines, vision normale ≥ 20 ΔE. En clair, 4 teintes
 * sont sous 3:1 de contraste : d'où la légende permanente et le tableau des
 * valeurs sous chaque graphique.
 */
const CLAIR = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const AUTRE = "#8c8c8c";
const SOMBRE = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];

/**
 * Couleur d'une entité, d'après sa place dans une liste FIXE (`ordre`).
 * Un service absent de la fenêtre ne décale pas les couleurs des autres.
 */
export function couleurSerie(cle: string, ordre: readonly string[], sombre: boolean): string {
  const teintes = sombre ? SOMBRE : CLAIR;
  const place = ordre.indexOf(cle);
  // Jamais de teinte recyclée : une entité inconnue (ou une 9e) prend un gris
  // neutre, que la légende nomme.
  return place >= 0 && place < teintes.length ? (teintes[place] as string) : AUTRE;
}
