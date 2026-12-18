import { act, renderHook, waitFor } from "@testing-library/react";
import { useStockProduit } from "./useStockProduit";
import type { StockProduit } from "./useStockProduit.types";

const STOCK: StockProduit = {
  productId: 6,
  quantity: 10,
  reserved: 0,
  available: 10,
  safetyStock: 5,
  lowSomewhere: false,
  warehouses: [
    { warehouseId: 3, quantity: 10, reserved: 0, available: 10, safetyStock: 5, version: 4, updatedAt: "2026-12-12T10:00:00Z" },
  ],
};

/** GET → le stock ; PUT → la réponse donnée. */
function simuler(put: { status: number; corps: unknown }): jest.Mock {
  const faux = jest.fn(async (_url: string, init?: RequestInit) => {
    const reponse = init?.method === "PUT" ? put : { status: 200, corps: STOCK };
    return { ok: reponse.status < 300, status: reponse.status, json: async () => reponse.corps } as Response;
  });
  global.fetch = faux as unknown as typeof fetch;
  return faux;
}

describe("useStockProduit", () => {
  it("envoie la quantité ABSOLUE et la version de la ligne, puis relit le stock", async () => {
    const faux = simuler({ status: 200, corps: {} });
    const { result } = renderHook(() => useStockProduit(6));
    await waitFor(() => expect(result.current.stock).toEqual(STOCK));

    await act(() => result.current.ajuster(STOCK.warehouses[0]!, 60, "RESTOCK"));

    const put = faux.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(put![1].body)).toEqual({ warehouseId: 3, quantity: 60, version: 4, reason: "RESTOCK" });
    await waitFor(() => expect(faux.mock.calls.filter(([, i]) => !i?.method || i.method === "GET")).toHaveLength(2));
    expect(result.current.succes).toMatch(/10 → 60/);
  });

  it("garde le refus 403 affiché après la relecture qui suit", async () => {
    // Régression : la relecture réussie effaçait l'erreur, et le 403 de
    // l'analyste disparaissait de l'écran avant d'avoir été lu.
    const faux = simuler({ status: 403, corps: { detail: "Rôle requis : admin, logistics." } });
    const { result } = renderHook(() => useStockProduit(6));
    await waitFor(() => expect(result.current.stock).toBeDefined());

    await act(() => result.current.ajuster(STOCK.warehouses[0]!, 60, "RESTOCK"));
    await waitFor(() => expect(faux).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.erreur).toEqual({ status: 403, message: "Rôle requis : admin, logistics." });
  });

  it("traduit le 412 du verrou optimiste en consigne claire", async () => {
    simuler({ status: 412, corps: { detail: "version-conflict" } });
    const { result } = renderHook(() => useStockProduit(6));
    await waitFor(() => expect(result.current.stock).toBeDefined());

    await act(() => result.current.ajuster(STOCK.warehouses[0]!, 60, "ADJUSTMENT"));
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.erreur?.status).toBe(412);
    expect(result.current.erreur?.message).toMatch(/stock relu/);
  });
});
