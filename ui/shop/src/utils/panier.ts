/**
 * Règles du panier, sans React ni navigateur : tout ce qui se décide ici se
 * teste sans monter un composant.
 *
 * Les bornes ne sont pas décoratives : `orders.orders` porte la contrainte
 * `CHECK (item_count BETWEEN 1 AND 50)` et le contrat OpenAPI limite à 50
 * lignes et 50 articles. Les faire respecter dans l'écran évite au client de
 * découvrir un 400 après avoir rempli son adresse.
 */
import type { Product } from "@/services/catalog.types";

export const MAX_LIGNES = 50;
export const MAX_ARTICLES = 50;
export const MAX_PAR_LIGNE = 50;

/** Une ligne de panier porte le prix VU au moment de l'ajout, pour l'afficher.
 *  Le prix qui fait foi reste celui que le Catalogue donne à la commande. */
export interface LignePanier {
  productId: number;
  sku: string;
  name: string;
  brand: string;
  priceCents: number;
  currency: string;
  quantity: number;
}

export type Panier = LignePanier[];

export type AjoutRefuse = "lignes" | "articles";

export interface ResultatAjout {
  panier: Panier;
  refus?: AjoutRefuse;
}

export function nombreArticles(panier: Panier): number {
  return panier.reduce((total, ligne) => total + ligne.quantity, 0);
}

export function totalCents(panier: Panier): number {
  return panier.reduce((total, ligne) => total + ligne.priceCents * ligne.quantity, 0);
}

export function ligneDeProduit(produit: Product, quantity: number): LignePanier {
  return {
    productId: produit.productId,
    sku: produit.sku,
    name: produit.name,
    brand: produit.brand,
    priceCents: produit.priceCents,
    currency: produit.currency,
    quantity,
  };
}

/**
 * Ajoute un produit, ou augmente sa quantité s'il est déjà là. Renvoie le
 * panier inchangé et la raison du refus si une borne est atteinte : l'appelant
 * affiche le message, le panier ne part jamais dans un état invalide.
 */
export function ajouter(panier: Panier, produit: Product, quantity = 1): ResultatAjout {
  const demande = Math.max(1, Math.trunc(quantity));
  const existante = panier.find((l) => l.productId === produit.productId);

  if (!existante && panier.length >= MAX_LIGNES) return { panier, refus: "lignes" };
  if (nombreArticles(panier) + demande > MAX_ARTICLES) return { panier, refus: "articles" };

  if (!existante) {
    return { panier: [...panier, ligneDeProduit(produit, demande)] };
  }
  const quantiteVoulue = Math.min(existante.quantity + demande, MAX_PAR_LIGNE);
  return {
    panier: panier.map((l) =>
      l.productId === produit.productId ? { ...l, quantity: quantiteVoulue } : l,
    ),
  };
}

/** Change la quantité d'une ligne. Zéro ou moins retire la ligne. */
export function changerQuantite(panier: Panier, productId: number, quantity: number): Panier {
  const voulue = Math.trunc(quantity);
  if (voulue <= 0) return retirer(panier, productId);

  const autres = nombreArticles(panier.filter((l) => l.productId !== productId));
  const plafond = Math.min(MAX_PAR_LIGNE, MAX_ARTICLES - autres);
  return panier.map((l) =>
    l.productId === productId ? { ...l, quantity: Math.max(1, Math.min(voulue, plafond)) } : l,
  );
}

export function retirer(panier: Panier, productId: number): Panier {
  return panier.filter((l) => l.productId !== productId);
}

/**
 * Relit un panier enregistré dans le navigateur. Tolérant par construction :
 * un stockage corrompu, une ancienne version du format ou une clé bricolée à
 * la main redonnent un panier vide plutôt qu'un écran blanc.
 */
export function depuisStockage(brut: string | null): Panier {
  if (!brut) return [];
  try {
    const donnees: unknown = JSON.parse(brut);
    if (!Array.isArray(donnees)) return [];
    return donnees
      .map((valeur) => {
        const l = (valeur ?? {}) as Record<string, unknown>;
        return {
          productId: Number(l.productId),
          sku: String(l.sku ?? ""),
          name: String(l.name ?? ""),
          brand: String(l.brand ?? ""),
          priceCents: Number(l.priceCents),
          currency: String(l.currency ?? "EUR"),
          quantity: Math.trunc(Number(l.quantity)),
        };
      })
      .filter(
        (l) =>
          Number.isInteger(l.productId) &&
          l.productId > 0 &&
          Number.isFinite(l.priceCents) &&
          l.priceCents >= 0 &&
          Number.isInteger(l.quantity) &&
          l.quantity > 0 &&
          l.quantity <= MAX_PAR_LIGNE,
      )
      .slice(0, MAX_LIGNES);
  } catch {
    return [];
  }
}
