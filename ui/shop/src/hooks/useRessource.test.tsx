import { act, renderHook, waitFor } from "@testing-library/react";
import { installerFetch } from "@/test/renderWithSession";
import { useRessource } from "./useRessource";

describe("useRessource", () => {
  it("expose les données quand le serveur répond 200", async () => {
    installerFetch({ "/api/dashboard/summary": { status: 200, corps: { ordersToday: 42 } } });

    const { result } = renderHook(() => useRessource<{ ordersToday: number }>("/api/dashboard/summary"));

    expect(result.current.chargement).toBe(true);
    await waitFor(() => expect(result.current.chargement).toBe(false));
    expect(result.current.donnees).toEqual({ ordersToday: 42 });
    expect(result.current.erreur).toBeUndefined();
  });

  it("conserve le code HTTP d'un refus, avec le détail du problem+json", async () => {
    // Le point le plus important de ce hook : un 403 ne doit PAS devenir un
    // écran vide. Le jury vient vérifier que le refus vient du serveur ;
    // l'écran doit donc l'afficher, pas le gommer.
    installerFetch({
      "/api/dashboard/services": {
        status: 403,
        corps: { status: 403, detail: "Rôle requis : admin." },
      },
    });

    const { result } = renderHook(() => useRessource("/api/dashboard/services"));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.erreur).toEqual({ status: 403, message: "Rôle requis : admin." });
    expect(result.current.donnees).toBeUndefined();
  });

  it("distingue un relevé non publié (503) d'un refus", async () => {
    installerFetch({
      "/api/dashboard/logistics": { status: 503, corps: { detail: "Relevé non publié." } },
    });

    const { result } = renderHook(() => useRessource("/api/dashboard/logistics"));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    // Un graphique à plat ressemble à une mesure ; une erreur, non.
    expect(result.current.erreur?.status).toBe(503);
  });

  it("se rabat sur `message` quand la réponse vient du BFF de la boutique", async () => {
    installerFetch({ "/api/dashboard/stream": { status: 401, corps: { message: "Connexion requise." } } });

    const { result } = renderHook(() => useRessource("/api/dashboard/stream"));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.erreur).toEqual({ status: 401, message: "Connexion requise." });
  });

  it("annonce un serveur injoignable sans faire planter l'écran", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("Failed to fetch");
    }) as unknown as typeof fetch;

    const { result } = renderHook(() => useRessource("/api/dashboard/summary"));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.erreur).toEqual({ status: 0, message: "Serveur injoignable." });
  });

  it("relit la ressource à la demande", async () => {
    const faux = installerFetch({ "/api/dashboard/alerts": { status: 200, corps: { alerts: [] } } });

    const { result } = renderHook(() => useRessource("/api/dashboard/alerts"));
    await waitFor(() => expect(result.current.chargement).toBe(false));
    const appelsInitiaux = faux.mock.calls.length;

    act(() => result.current.recharger());
    await waitFor(() => expect(faux.mock.calls.length).toBeGreaterThan(appelsInitiaux));
  });

  it("relit la ressource à intervalle fixe, sans repasser en chargement", async () => {
    jest.useFakeTimers();
    try {
      const faux = installerFetch({ "/api/dashboard/summary": { status: 200, corps: { n: 1 } } });
      const { result } = renderHook(() =>
        useRessource("/api/dashboard/summary", { rafraichirToutesLesMs: 15_000 }),
      );
      await waitFor(() => expect(result.current.chargement).toBe(false));
      const appelsInitiaux = faux.mock.calls.length;

      act(() => {
        jest.advanceTimersByTime(15_000);
      });
      // Les chiffres restent affichés pendant la relecture : pas de clignotement.
      expect(result.current.chargement).toBe(false);
      await waitFor(() => expect(faux.mock.calls.length).toBe(appelsInitiaux + 1));
      expect(result.current.donnees).toEqual({ n: 1 });
    } finally {
      jest.useRealTimers();
    }
  });
});
