"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Product } from "@/services/catalog.types";
import {
  ajouter as ajouterAuPanier,
  changerQuantite as changerQuantiteDuPanier,
  depuisStockage,
  nombreArticles,
  retirer as retirerDuPanier,
  totalCents as totalDuPanier,
  type AjoutRefuse,
  type Panier,
} from "@/utils/panier";
import type { CartState } from "./useCart.types";

/**
 * Le panier vit dans le NAVIGATEUR, pas sur le serveur.
 *
 * C'est un choix, pas une facilité : il n'existe aucun compte client dans le
 * projet (ADR-009), donc aucun endroit légitime où rattacher un panier côté
 * serveur. Le garder en local évite d'inventer une table « paniers anonymes »
 * et de conserver des données dont personne n'a besoin. Il n'y a rien de
 * sensible dedans — des identifiants de produits et des quantités — et le prix
 * qui fait foi reste celui que le Catalogue donne au moment de la commande.
 *
 * La version est dans la clé : le jour où la forme d'une ligne change, les
 * anciens paniers sont ignorés au lieu d'être mal relus.
 */
export const CLE_STOCKAGE = "market.panier.v1";

const CartContext = createContext<CartState | undefined>(undefined);

export function CartProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [lignes, setLignes] = useState<Panier>([]);
  const [pret, setPret] = useState(false);

  // Relecture APRÈS le premier rendu : le serveur n'a pas accès à
  // localStorage, et rendre autre chose que lui casserait l'hydratation.
  useEffect(() => {
    try {
      setLignes(depuisStockage(window.localStorage.getItem(CLE_STOCKAGE)));
    } catch {
      setLignes([]);
    }
    setPret(true);
  }, []);

  useEffect(() => {
    if (!pret) return;
    try {
      window.localStorage.setItem(CLE_STOCKAGE, JSON.stringify(lignes));
    } catch {
      // Stockage plein ou refusé (navigation privée) : le panier reste
      // utilisable le temps de la visite, il ne survivra simplement pas.
    }
  }, [lignes, pret]);

  const ajouter = useCallback(
    (produit: Product, quantity = 1): AjoutRefuse | undefined => {
      let refus: AjoutRefuse | undefined;
      setLignes((actuel) => {
        const resultat = ajouterAuPanier(actuel, produit, quantity);
        refus = resultat.refus;
        return resultat.panier;
      });
      return refus;
    },
    [],
  );

  const changerQuantite = useCallback((productId: number, quantity: number): void => {
    setLignes((actuel) => changerQuantiteDuPanier(actuel, productId, quantity));
  }, []);

  const retirer = useCallback((productId: number): void => {
    setLignes((actuel) => retirerDuPanier(actuel, productId));
  }, []);

  const vider = useCallback((): void => setLignes([]), []);

  const valeur = useMemo<CartState>(
    () => ({
      lignes,
      articles: nombreArticles(lignes),
      totalCents: totalDuPanier(lignes),
      pret,
      ajouter,
      changerQuantite,
      retirer,
      vider,
    }),
    [lignes, pret, ajouter, changerQuantite, retirer, vider],
  );

  return <CartContext.Provider value={valeur}>{children}</CartContext.Provider>;
}

/** Panier courant. Lève hors du `CartProvider` : une erreur franche au
 *  développement vaut mieux qu'un panier silencieusement vide en production. */
export function useCart(): CartState {
  const contexte = useContext(CartContext);
  if (!contexte) throw new Error("useCart doit être utilisé dans un <CartProvider>.");
  return contexte;
}
