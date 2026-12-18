// ⚠️ SERVEUR UNIQUEMENT (importe gateway.server.ts).
// Traduit les besoins de la boutique en requêtes GraphQL du catalogue. Les
// champs demandés sont volontairement limités à ce que la vitrine affiche.
import { gatewayGraphQL } from "./gateway.server";
import type {
  CategoryCount,
  Product,
  ProductPage,
  SearchProductsParams,
} from "./catalog.types";

const CHAMPS_PRODUIT = `
  productId
  sku
  name
  slug
  brand
  category
  subcategory
  description
  priceCents
  currency
  status
  attributes
  tags
  rating { average count }
`;

const RECHERCHE = `
  query Vitrine($text: String, $category: String, $limit: Int, $offset: Int) {
    searchProducts(text: $text, category: $category, status: active, limit: $limit, offset: $offset) {
      total
      limit
      offset
      items { ${CHAMPS_PRODUIT} }
    }
  }
`;

const FICHE = `
  query Fiche($productId: Int!) {
    product(productId: $productId) { ${CHAMPS_PRODUIT} }
  }
`;

/**
 * Noms de plusieurs produits d'un coup. Sert aux ALERTES du dashboard :
 * « produit 6 risque la rupture » ne dit rien à personne, « Câble USB-C Orbit
 * Plus » se comprend tout de suite. Une seule requête GraphQL pour toute la
 * liste : une par alerte en ferait douze.
 */
const PAR_IDS = `
  query ParIds($ids: [Int!]!) {
    products(ids: $ids) {
      productId
      name
      brand
      status
    }
  }
`;

/** Plafond aligné sur MAX_PAGE_SIZE du catalogue : au-delà il répond 400. */
export const LIMITE_MAX = 100;
export const LIMITE_DEFAUT = 24;

export async function searchProducts(params: SearchProductsParams = {}): Promise<ProductPage> {
  const limit = Math.min(Math.max(params.limit ?? LIMITE_DEFAUT, 1), LIMITE_MAX);
  const offset = Math.max(params.offset ?? 0, 0);

  const data = await gatewayGraphQL<{ searchProducts: ProductPage }>(RECHERCHE, {
    // `null` et non `undefined` : GraphQL ignore alors le filtre.
    text: params.text?.trim() || null,
    category: params.category?.trim() || null,
    limit,
    offset,
  });
  return data.searchProducts;
}

/** `null` si le produit est inconnu ou archivé (la vitrine ne montre que l'actif). */
export async function getProduct(productId: number): Promise<Product | null> {
  if (!Number.isInteger(productId) || productId < 1) return null;

  const data = await gatewayGraphQL<{ product: Product | null }>(FICHE, { productId });
  const produit = data.product;
  if (!produit || produit.status !== "active") return null;
  return produit;
}

/**
 * Noms et marques, par identifiant. Un produit ARCHIVÉ est renvoyé lui aussi :
 * une alerte de stock peut porter sur un produit retiré de la vitrine, et
 * l'écran doit quand même pouvoir le nommer.
 */
export async function productNamesByIds(
  ids: readonly number[],
): Promise<Record<number, { name: string; brand: string }>> {
  const propres = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(
    0,
    LIMITE_MAX,
  );
  if (propres.length === 0) return {};

  const data = await gatewayGraphQL<{
    products: { productId: number; name: string; brand: string }[];
  }>(PAR_IDS, { ids: propres });

  const noms: Record<number, { name: string; brand: string }> = {};
  for (const produit of data.products) {
    noms[produit.productId] = { name: produit.name, brand: produit.brand };
  }
  return noms;
}

/**
 * Rubriques du catalogue, avec leur nombre de produits en vente.
 *
 * Pourquoi ne pas utiliser la query GraphQL `categories` ? Parce qu'elle est
 * REFUSÉE au rôle `service_account` (matrice RBAC : admin, catalog_manager,
 * analyst, logistics) — c'est une donnée de pilotage, destinée au dashboard, et
 * ce choix de moindre privilège est volontaire. La boutique agrège donc
 * elle-même, en parcourant le catalogue par pages de 100.
 *
 * Résultat gardé en mémoire : le catalogue bouge peu, et sans cela chaque
 * visiteur déclencherait 3 appels à la gateway.
 */
const CACHE_CATEGORIES_MS = 5 * 60 * 1000;
let cacheCategories: { valeur: CategoryCount[]; expireLe: number } | undefined;

export function resetCategoriesCache(): void {
  cacheCategories = undefined;
}

export async function listCategories(): Promise<CategoryCount[]> {
  if (cacheCategories && Date.now() < cacheCategories.expireLe) return cacheCategories.valeur;

  const compte = new Map<string, number>();
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  // Garde-fou : jamais plus de 20 pages, même si le total renvoyé est aberrant.
  for (let page = 0; page < 20 && offset < total; page += 1) {
    const lot = await searchProducts({ limit: LIMITE_MAX, offset });
    total = lot.total;
    for (const produit of lot.items) {
      compte.set(produit.category, (compte.get(produit.category) ?? 0) + 1);
    }
    if (lot.items.length === 0) break;
    offset += lot.items.length;
  }

  const valeur = [...compte.entries()]
    .map(([category, nombre]) => ({ category, total: nombre }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category, "fr"));

  cacheCategories = { valeur, expireLe: Date.now() + CACHE_CATEGORIES_MS };
  return valeur;
}
