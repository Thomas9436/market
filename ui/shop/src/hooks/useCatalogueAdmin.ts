"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CatalogProduct } from "@/services/dashboard.types";
import type {
  CreationProduit,
  ModificationProduit,
  UseCatalogueAdminResult,
} from "./useCatalogueAdmin.types";

interface ReponseGraphQL<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[];
  detail?: string;
  message?: string;
}

/**
 * Onglet Catalogue : lecture et écriture par l'API **GraphQL** du catalogue, à
 * travers le BFF (`POST /api/dashboard/catalogue`).
 *
 * Le navigateur n'envoie pas de requête GraphQL : il nomme une **opération**, et
 * le serveur choisit le texte de la requête. Sans cela, la page pourrait
 * interroger n'importe quel champ du schéma avec les droits de la personne
 * connectée.
 *
 * Les droits restent ceux du catalogue, vérifiés **par requête et par
 * mutation** (`@requireRoles`) : un `analyst` lit les produits et reçoit un
 * `FORBIDDEN` sur `createProduct`. Ce hook ne filtre rien de son côté — il
 * affiche le refus du serveur.
 */
export function useCatalogueAdmin(recherche: string): UseCatalogueAdminResult {
  const [produits, setProduits] = useState<CatalogProduct[]>([]);
  const [total, setTotal] = useState(0);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<{ status: number; message: string } | undefined>();
  const [succes, setSucces] = useState<string | undefined>();
  const [envoi, setEnvoi] = useState(false);
  const [tour, setTour] = useState(0);

  const recharger = useCallback(() => setTour((n) => n + 1), []);

  const appeler = useCallback(
    async <T,>(operation: string, variables: Record<string, unknown>): Promise<T> => {
      const res = await fetch("/api/dashboard/catalogue", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ operation, variables }),
      });
      const corps = (await res.json().catch(() => ({}))) as ReponseGraphQL<T>;
      if (!res.ok) {
        const probleme = { status: res.status, message: corps.detail ?? corps.message ?? `Refusé (${res.status}).` };
        throw probleme;
      }
      // GraphQL répond 200 même pour un refus de rôle : le code est dans
      // `extensions.code` (FORBIDDEN). On le remonte comme un vrai 403, sinon
      // l'écran annoncerait un succès.
      if (corps.errors?.length) {
        const premiere = corps.errors[0];
        const code = premiere?.extensions?.code;
        throw {
          status: code === "FORBIDDEN" ? 403 : code === "UNAUTHENTICATED" ? 401 : 400,
          message: premiere?.message ?? "Erreur du catalogue.",
        };
      }
      if (!corps.data) throw { status: 502, message: "Réponse du catalogue vide." };
      return corps.data;
    },
    [],
  );

  useEffect(() => {
    let vivant = true;
    setChargement(true);

    appeler<{ searchProducts: { total: number; items: CatalogProduct[] } }>("DashboardProducts", {
      text: recherche.trim() || undefined,
      limit: 25,
      offset: 0,
    })
      .then((donnees) => {
        if (!vivant) return;
        setProduits(donnees.searchProducts.items);
        setTotal(donnees.searchProducts.total);
        setErreur(undefined);
      })
      .catch((err: { status: number; message: string }) => {
        if (!vivant) return;
        setProduits([]);
        setErreur(err);
      })
      .finally(() => {
        if (vivant) setChargement(false);
      });

    return () => {
      vivant = false;
    };
  }, [appeler, recherche, tour]);

  const agir = useCallback(
    async (operation: string, variables: Record<string, unknown>, message: string) => {
      setEnvoi(true);
      setErreur(undefined);
      setSucces(undefined);
      try {
        await appeler(operation, variables);
        setSucces(message);
        recharger();
      } catch (err) {
        setErreur(err as { status: number; message: string });
      } finally {
        setEnvoi(false);
      }
    },
    [appeler, recharger],
  );

  const creer = useCallback(
    async (entree: CreationProduit) => {
      // Clé d'idempotence fabriquée ICI, une fois par formulaire envoyé :
      // rejouer le même appel (double clic, reprise après coupure) ne crée
      // jamais un second produit — c'est la saga `createProduct` du catalogue.
      const requestId = `dashboard-${crypto.randomUUID()}`;
      await agir(
        "DashboardCreateProduct",
        { input: { requestId, ...entree } },
        `Produit « ${entree.name} » créé.`,
      );
    },
    [agir],
  );

  const modifier = useCallback(
    async (productId: number, entree: ModificationProduit) => {
      await agir(
        "DashboardUpdateProduct",
        { productId, input: entree },
        `Produit ${productId} modifié.`,
      );
    },
    [agir],
  );

  const archiver = useCallback(
    async (productId: number) => {
      // On archive, on ne supprime pas : un produit déjà commandé doit rester
      // lisible dans l'historique (règle du projet, refusée par le Stock sinon).
      await agir("DashboardArchiveProduct", { productId }, `Produit ${productId} archivé.`);
    },
    [agir],
  );

  return useMemo(
    () => ({
      produits,
      total,
      chargement,
      erreur,
      succes,
      envoi,
      recharger,
      creer,
      modifier,
      archiver,
    }),
    [produits, total, chargement, erreur, succes, envoi, recharger, creer, modifier, archiver],
  );
}
