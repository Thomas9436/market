import { renderHook, waitFor } from "@testing-library/react";
import * as shopApi from "@/services/shopApi";
import { unProduit } from "@/test/fixtures";
import { useProduct } from "./useProduct";

jest.mock("@/services/shopApi", () => {
  const reel = jest.requireActual("@/services/shopApi");
  return { ...reel, fetchProduct: jest.fn() };
});
const fetchProduct = jest.mocked(shopApi.fetchProduct);

describe("useProduct", () => {
  it("expose la fiche produit", async () => {
    fetchProduct.mockResolvedValue(unProduit());

    const { result } = renderHook(() => useProduct(42));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.product?.name).toBe("Casque audio Aria X");
    expect(result.current.notFound).toBe(false);
  });

  it("distingue un 404 d'une panne", async () => {
    fetchProduct.mockRejectedValue(new shopApi.ShopApiError("inconnu", 404));

    const { result } = renderHook(() => useProduct(99999));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.notFound).toBe(true);
    expect(result.current.error).toBeUndefined();
  });

  it("signale une panne du catalogue", async () => {
    fetchProduct.mockRejectedValue(new shopApi.ShopApiError("boom", 503));

    const { result } = renderHook(() => useProduct(42));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.notFound).toBe(false);
    expect(result.current.error).toBe("boom");
  });
});
