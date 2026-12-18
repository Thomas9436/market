import { renderWithTheme, screen } from "@/test/renderWithTheme";
import type { SalesHistory as Historique } from "@/services/dashboard.types";
import { SalesHistory, evolution } from "./SalesHistory";

const HISTORIQUE: Historique = {
  generatedAt: "2026-12-12T15:00:00Z",
  timezone: "Europe/Paris",
  periodDays: 2,
  days: [
    { day: "2026-12-10", orders: 2, revenueCents: 10_000, unitsSold: 3, averageBasketCents: 5_000 },
    { day: "2026-12-11", orders: 1, revenueCents: 5_000, unitsSold: 1, averageBasketCents: 5_000 },
  ],
  totals: { fromDay: "2026-12-10", toDay: "2026-12-11", orders: 3, revenueCents: 15_000, unitsSold: 4, averageBasketCents: 5_000 },
  previous: { fromDay: "2026-12-08", toDay: "2026-12-09", orders: 4, revenueCents: 10_000, unitsSold: 4, averageBasketCents: 2_500 },
  topProducts: [{ productId: 6, orders: 2, revenueCents: 9_000, unitsSold: 2 }],
  warehouses: [
    { warehouseId: 1, code: "WH-PAR-N", revenueCents: 12_000, unitsSold: 3 },
    { warehouseId: null, code: "non attribué", revenueCents: 3_000, unitsSold: 1 },
  ],
  channels: [{ channel: "MOBILE_APP", orders: 3, revenueCents: 15_000 }],
};

describe("SalesHistory", () => {
  it("compare chaque total aux 30 jours précédents", () => {
    renderWithTheme(<SalesHistory historique={HISTORIQUE} nomsProduits={{}} />);
    expect(screen.getByText("+50 % vs 30 j précédents")).toBeInTheDocument();
    expect(screen.getByText("−25 % vs 30 j précédents")).toBeInTheDocument();
    expect(screen.getByText("+100 % vs 30 j précédents")).toBeInTheDocument();
  });

  it("nomme les produits par le catalogue, et retombe sur l'identifiant", () => {
    const { rerender } = renderWithTheme(<SalesHistory historique={HISTORIQUE} nomsProduits={{}} />);
    expect(screen.getByText("Produit 6")).toBeInTheDocument();
    rerender(<SalesHistory historique={HISTORIQUE} nomsProduits={{ 6: { name: "Montre Pulse" } }} />);
    expect(screen.getByText("Montre Pulse")).toBeInTheDocument();
  });

  it("traduit les canaux et garde la ligne d'entrepôt non attribué", () => {
    renderWithTheme(<SalesHistory historique={HISTORIQUE} nomsProduits={{}} />);
    expect(screen.getByText("Application mobile")).toBeInTheDocument();
    expect(screen.getByText("non attribué")).toBeInTheDocument();
  });
});

describe("evolution", () => {
  it("n'invente pas d'évolution sans période de comparaison", () => {
    expect(evolution(10, 0)).toBeUndefined();
    expect(evolution(10, 10)).toBe("±0 % vs 30 j précédents");
  });
});
