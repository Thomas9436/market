import { act, renderHook, waitFor } from "@testing-library/react";
import { useCatalogueAdmin } from "./useCatalogueAdmin";

/**
 * Ce hook est le seul du dashboard qui ÉCRIT. Deux choses se vérifient ici et
 * nulle part ailleurs :
 *
 *  - un refus de rôle GraphQL arrive dans un **200** (le code est dans
 *    `errors[].extensions.code`) : s'il n'était pas traduit en 403, l'écran
 *    annoncerait un succès alors que rien n'a été créé ;
 *  - la clé d'idempotence (`requestId`) est fabriquée **une fois par envoi**.
 */
function fauxFetch(reponses: { status?: number; corps: unknown }[]): jest.Mock {
  const file = [...reponses];
  const faux = jest.fn(async () => {
    const suivante = file.shift() ?? { status: 200, corps: { data: {} } };
    const status = suivante.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => suivante.corps,
    } as Response;
  });
  global.fetch = faux as unknown as typeof fetch;
  return faux;
}

const unePage = (items: unknown[] = []) => ({
  corps: { data: { searchProducts: { total: items.length, items } } },
});

const unProduit = {
  productId: 1,
  sku: "SKU-1",
  name: "Casque Nova",
  brand: "Nova",
  category: "audio",
  priceCents: 4900,
  status: "active",
};

describe("useCatalogueAdmin", () => {
  it("charge les produits et le total", async () => {
    fauxFetch([unePage([unProduit])]);

    const { result } = renderHook(() => useCatalogueAdmin(""));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.produits).toHaveLength(1);
    expect(result.current.total).toBe(1);
    expect(result.current.erreur).toBeUndefined();
  });

  it("nomme une opération au serveur, jamais une requête GraphQL", async () => {
    const faux = fauxFetch([unePage()]);

    renderHook(() => useCatalogueAdmin("  casque  "));
    await waitFor(() => expect(faux).toHaveBeenCalled());

    const corps = JSON.parse((faux.mock.calls[0]?.[1] as RequestInit).body as string);
    expect(corps.operation).toBe("DashboardProducts");
    expect(corps.variables.text).toBe("casque");
    // Si le navigateur pouvait envoyer le texte de la requête, il interrogerait
    // n'importe quel champ du schéma avec les droits de la personne connectée.
    expect(corps).not.toHaveProperty("query");
  });

  it("traduit un FORBIDDEN GraphQL rendu dans un 200 en véritable 403", async () => {
    fauxFetch([
      {
        status: 200,
        corps: {
          errors: [{ message: "Rôle insuffisant.", extensions: { code: "FORBIDDEN" } }],
        },
      },
    ]);

    const { result } = renderHook(() => useCatalogueAdmin(""));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.erreur).toEqual({ status: 403, message: "Rôle insuffisant." });
    expect(result.current.produits).toEqual([]);
  });

  it("traduit un UNAUTHENTICATED en 401", async () => {
    fauxFetch([
      {
        status: 200,
        corps: { errors: [{ message: "Jeton absent.", extensions: { code: "UNAUTHENTICATED" } }] },
      },
    ]);

    const { result } = renderHook(() => useCatalogueAdmin(""));
    await waitFor(() => expect(result.current.erreur?.status).toBe(401));
  });

  it("fabrique une clé d'idempotence par création, et une nouvelle à chaque envoi", async () => {
    const faux = fauxFetch([
      unePage(),
      { corps: { data: { createProduct: { productId: 9 } } } },
      unePage([unProduit]),
      { corps: { data: { createProduct: { productId: 10 } } } },
      unePage([unProduit]),
    ]);

    const { result } = renderHook(() => useCatalogueAdmin(""));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    const entree = {
      sku: "SKU-9",
      name: "Lampe Halo",
      brand: "Halo",
      category: "maison",
      priceCents: 3200,
    };
    // `act` : ces appels changent l'état du hook (envoi, succès, erreur), et
    // React veut que les mises à jour soient regroupées comme dans un vrai
    // rendu.
    await act(async () => {
      await result.current.creer(entree);
    });
    await act(async () => {
      await result.current.creer(entree);
    });

    const creations = faux.mock.calls
      .map(([, init]) => JSON.parse((init as RequestInit).body as string))
      .filter((corps) => corps.operation === "DashboardCreateProduct");

    expect(creations).toHaveLength(2);
    const cles = creations.map((corps) => corps.variables.input.requestId);
    expect(cles[0]).toMatch(/^dashboard-/);
    // Deux envois volontaires = deux produits. L'idempotence protège du rejeu
    // d'un MÊME envoi, pas d'un second clic délibéré.
    expect(cles[0]).not.toBe(cles[1]);
  });

  it("annonce le succès d'un archivage et relit la liste", async () => {
    const faux = fauxFetch([
      unePage([unProduit]),
      { corps: { data: { archiveProduct: { productId: 1, status: "inactive" } } } },
      unePage([{ ...unProduit, status: "inactive" }]),
    ]);

    const { result } = renderHook(() => useCatalogueAdmin(""));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    await act(async () => {
      await result.current.archiver(1);
    });

    await waitFor(() => expect(result.current.succes).toBe("Produit 1 archivé."));
    const operations = faux.mock.calls.map(
      ([, init]) => JSON.parse((init as RequestInit).body as string).operation,
    );
    // On archive, on ne supprime pas : un produit déjà commandé doit rester
    // lisible dans l'historique.
    expect(operations).toContain("DashboardArchiveProduct");
    expect(operations).not.toContain("DashboardDeleteProduct");
    expect(operations.filter((o: string) => o === "DashboardProducts").length).toBeGreaterThan(1);
  });

  it("affiche le refus du serveur sur une écriture, sans message de succès", async () => {
    fauxFetch([
      unePage([unProduit]),
      {
        status: 200,
        corps: {
          errors: [
            { message: "Rôle requis : admin, catalog_manager.", extensions: { code: "FORBIDDEN" } },
          ],
        },
      },
    ]);

    const { result } = renderHook(() => useCatalogueAdmin(""));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    await act(async () => {
      await result.current.archiver(1);
    });

    await waitFor(() => expect(result.current.erreur?.status).toBe(403));
    expect(result.current.succes).toBeUndefined();
  });
});
