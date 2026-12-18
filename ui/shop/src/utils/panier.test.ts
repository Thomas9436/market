import { unProduit } from "@/test/fixtures";
import {
  ajouter,
  changerQuantite,
  depuisStockage,
  MAX_ARTICLES,
  MAX_LIGNES,
  nombreArticles,
  retirer,
  totalCents,
  type Panier,
} from "./panier";

const ligne = (productId: number, quantity = 1, priceCents = 1000) => ({
  productId,
  sku: `SKU-${productId}`,
  name: `Produit ${productId}`,
  brand: "Market",
  priceCents,
  currency: "EUR",
  quantity,
});

describe("panier", () => {
  it("ajoute un produit absent", () => {
    const { panier, refus } = ajouter([], unProduit({ productId: 7 }), 2);

    expect(refus).toBeUndefined();
    expect(panier).toHaveLength(1);
    expect(panier[0]).toMatchObject({ productId: 7, quantity: 2 });
  });

  it("additionne les quantités d'un produit déjà présent, sans créer de ligne", () => {
    const depart: Panier = [ligne(7, 2)];
    const { panier } = ajouter(depart, unProduit({ productId: 7 }), 3);

    expect(panier).toHaveLength(1);
    expect(panier[0]?.quantity).toBe(5);
  });

  it("refuse une 51e ligne : c'est la limite du contrat et de la base", () => {
    const plein: Panier = Array.from({ length: MAX_LIGNES }, (_, i) => ligne(i + 1));
    const { panier, refus } = ajouter(plein, unProduit({ productId: 999 }));

    expect(refus).toBe("lignes");
    expect(panier).toBe(plein);
  });

  it("refuse de dépasser 50 articles au total", () => {
    const presquePlein: Panier = [ligne(1, MAX_ARTICLES - 1)];
    const { panier, refus } = ajouter(presquePlein, unProduit({ productId: 2 }), 2);

    expect(refus).toBe("articles");
    expect(nombreArticles(panier)).toBe(MAX_ARTICLES - 1);
  });

  it("borne une quantité modifiée par ce qui reste de place", () => {
    const panier: Panier = [ligne(1, 40), ligne(2, 2)];
    const apres = changerQuantite(panier, 2, 30);

    // 40 articles sont déjà pris par l'autre ligne : il en reste 10.
    expect(apres.find((l) => l.productId === 2)?.quantity).toBe(10);
    expect(nombreArticles(apres)).toBe(MAX_ARTICLES);
  });

  it("retire la ligne quand la quantité tombe à zéro", () => {
    expect(changerQuantite([ligne(1, 1)], 1, 0)).toEqual([]);
  });

  it("retire une ligne nommément", () => {
    expect(retirer([ligne(1), ligne(2)], 1)).toEqual([ligne(2)]);
  });

  it("calcule le total en centimes, sans arrondi", () => {
    expect(totalCents([ligne(1, 3, 1995), ligne(2, 1, 500)])).toBe(6485);
  });

  describe("relecture du panier enregistré", () => {
    it("rend un panier vide si rien n'est stocké", () => {
      expect(depuisStockage(null)).toEqual([]);
    });

    it("ne casse pas sur un stockage corrompu", () => {
      expect(depuisStockage("{ pas du json")).toEqual([]);
      expect(depuisStockage('"une chaîne"')).toEqual([]);
    });

    it("écarte les lignes aberrantes plutôt que de les afficher", () => {
      const brut = JSON.stringify([
        ligne(1, 2),
        { ...ligne(2, 0) }, // quantité nulle
        { ...ligne(3, 1), productId: -5 }, // identifiant impossible
        { ...ligne(4, 1), priceCents: "gratuit" }, // prix illisible
      ]);

      expect(depuisStockage(brut)).toEqual([ligne(1, 2)]);
    });
  });
});
