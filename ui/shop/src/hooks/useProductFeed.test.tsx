import { act, renderHook, waitFor } from "@testing-library/react";
import * as shopApi from "@/services/shopApi";
import { unePage, unProduit } from "@/test/fixtures";
import { TAILLE_PAGE, useProductFeed } from "./useProductFeed";

jest.mock("@/services/shopApi");
const fetchProducts = jest.mocked(shopApi.fetchProducts);

describe("useProductFeed", () => {
  beforeEach(() => fetchProducts.mockReset());

  it("ajoute la page suivante aux produits déjà affichés", async () => {
    fetchProducts
      .mockResolvedValueOnce({ ...unePage([unProduit({ productId: 1 })]), total: 2 })
      .mockResolvedValueOnce({ ...unePage([unProduit({ productId: 2 })]), total: 2 });

    const { result } = renderHook(() => useProductFeed());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.products).toHaveLength(2));

    expect(fetchProducts).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: TAILLE_PAGE, offset: 1 }),
      expect.any(AbortSignal),
    );
    expect(result.current.hasMore).toBe(false);
  });

  it("repart de la première page quand le filtre change", async () => {
    fetchProducts.mockResolvedValue({ ...unePage([unProduit()]), total: 1 });

    const { result, rerender } = renderHook((p: { text?: string }) => useProductFeed(p), {
      initialProps: {},
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ text: "casque" });
    await waitFor(() =>
      expect(fetchProducts).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: "casque", offset: 0 }),
        expect.any(AbortSignal),
      ),
    );
  });
});
