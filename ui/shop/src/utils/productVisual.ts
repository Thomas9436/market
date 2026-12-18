/**
 * Le catalogue généré n'a AUCUNE image produit. Plutôt qu'un cadre gris
 * « image manquante », on fabrique un visuel qui a l'air voulu : un dégradé
 * doux + le monogramme de la marque.
 *
 * Deux règles qui font que ça ressemble à une direction artistique et non à du
 * hasard :
 *  - la teinte vient de la CATÉGORIE → tous les casques se ressemblent, et
 *    l'œil apprend à reconnaître une rubrique dans la grille ;
 *  - seul l'angle du dégradé vient du product_id → de la variété à l'intérieur
 *    d'une catégorie, sans jamais sortir de la palette.
 *
 * Palettes choisies à la main (désaturées, chaudes), pas générées : du HSL
 * aléatoire donne presque toujours au moins une couleur criarde.
 */
export interface VisualPalette {
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly ink: string;
  readonly fromDark: string;
  readonly toDark: string;
  readonly inkDark: string;
}

export const VISUAL_PALETTES: readonly VisualPalette[] = [
  { name: "sauge",   from: "#DCE5D7", to: "#AFC3A6", ink: "#3C5235", fromDark: "#1C2A1E", toDark: "#2E432F", inkDark: "#A8C49E" },
  { name: "argile",  from: "#F0DDD2", to: "#D9B6A1", ink: "#5E3B2A", fromDark: "#2C1E18", toDark: "#453024", inkDark: "#D4A98F" },
  { name: "sable",   from: "#F1E8D6", to: "#DCC9A4", ink: "#584A2C", fromDark: "#2A2518", toDark: "#423A24", inkDark: "#D3BE93" },
  { name: "ciel",    from: "#D8E3EB", to: "#AFC6D7", ink: "#2F4455", fromDark: "#171F26", toDark: "#26343F", inkDark: "#9FBACD" },
  { name: "lilas",   from: "#E3DDEB", to: "#C2B7D7", ink: "#423758", fromDark: "#1F1B28", toDark: "#322A42", inkDark: "#B5A8CE" },
  { name: "rose",    from: "#EFDADF", to: "#D9B1BA", ink: "#58333C", fromDark: "#271A1D", toDark: "#3E2A2F", inkDark: "#CFA3AC" },
  { name: "menthe",  from: "#D6E9E3", to: "#A8CFC5", ink: "#2C4D45", fromDark: "#17251F", toDark: "#243B34", inkDark: "#9BC8BC" },
  { name: "pierre",  from: "#E6E3DE", to: "#C7C2B9", ink: "#45413A", fromDark: "#1E1E1C", toDark: "#33322E", inkDark: "#BCB6AC" },
] as const;

/**
 * Hachage de chaîne déterministe (djb2). Il faut que la MÊME catégorie donne
 * toujours la même teinte, y compris entre le rendu serveur et le navigateur :
 * un `Math.random()` provoquerait une erreur d'hydratation.
 */
export function hashString(valeur: string): number {
  let h = 5381;
  for (let i = 0; i < valeur.length; i += 1) {
    h = ((h << 5) + h + valeur.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Teinte d'un produit. La clé est la SOUS-catégorie quand elle existe, la
 * catégorie sinon.
 *
 * Pourquoi pas la catégorie seule, comme au début ? Parce que « Accessoires »
 * couvre 91 des 288 produits en vente : la première page de la vitrine était
 * un aplat beige du haut en bas. Par sous-catégorie, les câbles, les coques et
 * les chargeurs se distinguent, et deux produits de la même rubrique se
 * ressemblent toujours.
 */
export function paletteFor(category: string, subcategory?: string | null): VisualPalette {
  const cle = (subcategory?.trim() || category).toLowerCase();
  const index = hashString(cle) % VISUAL_PALETTES.length;
  return VISUAL_PALETTES[index] as VisualPalette;
}

/** Angle du dégradé : 8 orientations possibles, pour varier sans désordre. */
export function angleFor(productId: number): number {
  return (productId % 8) * 45;
}

/**
 * Monogramme : deux lettres si la marque a deux mots (« Aria Lab » -> « AL »),
 * sinon la première lettre. Sans marque, on se rabat sur le nom du produit.
 */
export function monogramFor(brand: string, fallback = "M"): string {
  const mots = brand.trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return fallback.trim().charAt(0).toUpperCase() || "M";
  if (mots.length === 1) return (mots[0] as string).charAt(0).toUpperCase();
  return ((mots[0] as string).charAt(0) + (mots[1] as string).charAt(0)).toUpperCase();
}
