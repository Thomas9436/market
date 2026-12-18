import { renderHook, waitFor } from "@testing-library/react";
import { installerFetch } from "@/test/renderWithSession";
import type { OrderSummary } from "@/services/orders.types";
import { useMyOrders } from "./useMyOrders";

function uneCommande(surcharge: Partial<OrderSummary> = {}): OrderSummary {
  return {
    orderId: 1,
    orderRef: "ORD-00000001",
    createdAt: "2026-12-10T10:00:00.000Z",
    status: "PAID",
    totalCents: 7400,
    itemCount: 1,
    channel: "WEB",
    customerRef: "CUS-0000001",
    customerDisplay: "Alex Durand",
    shippingRegion: null,
    ...surcharge,
  };
}

describe("useMyOrders", () => {
  it("expose les commandes du compte connecté", async () => {
    installerFetch({ "/api/orders": { status: 200, corps: { items: [uneCommande()], total: 1 } } });

    const { result } = renderHook(() => useMyOrders());
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.commandes).toHaveLength(1);
    expect(result.current.total).toBe(1);
    expect(result.current.nonConnecte).toBe(false);
    expect(result.current.erreur).toBeUndefined();
  });

  it("traite le 401 comme « personne n'est connecté », pas comme une panne", async () => {
    installerFetch({ "/api/orders": { status: 401, corps: { message: "no" } } });

    const { result } = renderHook(() => useMyOrders());
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.nonConnecte).toBe(true);
    expect(result.current.erreur).toBeUndefined();
    expect(result.current.commandes).toEqual([]);
  });

  it("signale une panne du serveur sans prétendre qu'il n'y a pas de commande", async () => {
    installerFetch({ "/api/orders": { status: 502, corps: {} } });

    const { result } = renderHook(() => useMyOrders());
    await waitFor(() => expect(result.current.chargement).toBe(false));

    expect(result.current.nonConnecte).toBe(false);
    expect(result.current.erreur).toBeDefined();
  });
});
