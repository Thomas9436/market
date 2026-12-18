import { act, renderHook, waitFor } from "@testing-library/react";
import * as shopApi from "@/services/shopApi";
import { unePage, unProduit } from "@/test/fixtures";
import { useProducts } from "./useProducts";

// Le hook est testé SANS réseau : on remplace la couche services.
jest.mock("@/services/shopApi");
const fetchProducts = jest.mocked(shopApi.fetchProducts);

describe("useProducts", () => {
  it("expose les produits et le total après chargement", async () => {
    fetchProducts.mockResolvedValue(unePage([unProduit(), unProduit({ productId: 43 })]));

    const { result } = renderHook(() => useProducts());

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.products).toHaveLength(2);
    expect(result.current.total).toBe(2);
    expect(result.current.error).toBeUndefined();
  });

  it("transmet les filtres à la couche services", async () => {
    fetchProducts.mockResolvedValue(unePage([]));

    const { result } = renderHook(() => useProducts({ text: "casque", limit: 10 }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchProducts).toHaveBeenCalledWith(
      expect.objectContaining({ text: "casque", limit: 10 }),
      expect.any(AbortSignal),
    );
  });

  it("remonte un message d'erreur et vide la liste", async () => {
    fetchProducts.mockRejectedValue(new Error("Catalogue indisponible."));

    const { result } = renderHook(() => useProducts());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe("Catalogue indisponible.");
    expect(result.current.products).toEqual([]);
  });

  it("relance la requête via refetch", async () => {
    fetchProducts.mockResolvedValue(unePage());

    const { result } = renderHook(() => useProducts());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchProducts).toHaveBeenCalledTimes(1);

    act(() => result.current.refetch());
    await waitFor(() => expect(fetchProducts).toHaveBeenCalledTimes(2));
  });

  it("annule la requête en cours au démontage", async () => {
    fetchProducts.mockResolvedValue(unePage());

    const { unmount } = renderHook(() => useProducts());
    const signal = fetchProducts.mock.calls[0]?.[1] as AbortSignal;
    expect(signal.aborted).toBe(false);

    unmount();
    expect(signal.aborted).toBe(true);
  });
});
