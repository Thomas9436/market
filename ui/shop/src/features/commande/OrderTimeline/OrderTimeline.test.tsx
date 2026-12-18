import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { OrderTimeline } from "./OrderTimeline";

describe("OrderTimeline", () => {
  it("montre les cinq étapes et marque celle où en est la commande", () => {
    renderWithTheme(<OrderTimeline status="PAID" createdAt="2026-12-10T10:00:00.000Z" />);

    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    const courante = screen.getByRole("listitem", { current: "step" });
    expect(courante).toHaveTextContent("Paiement accepté");
  });

  it("traite PENDING et STOCK_RESERVED comme une seule étape : commande reçue", () => {
    const { unmount } = renderWithTheme(<OrderTimeline status="PENDING" />);
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Commande reçue");
    unmount();

    renderWithTheme(<OrderTimeline status="STOCK_RESERVED" />);
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Commande reçue");
  });

  it("n'affiche pas d'étapes « à venir » sur une commande refusée", () => {
    renderWithTheme(<OrderTimeline status="PAYMENT_FAILED" />);

    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Parcours interrompu/);
    expect(screen.getByRole("status")).toHaveTextContent(/stock réservé a été rendu/);
  });

  it("affiche la date de la commande sous la première étape", () => {
    renderWithTheme(<OrderTimeline status="SHIPPED" createdAt="2026-12-10T10:00:00.000Z" />);
    expect(screen.getByText(/10\/12\/2026/)).toBeInTheDocument();
  });
});
