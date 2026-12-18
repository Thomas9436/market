import { CLE_STOCKAGE } from "@/hooks/useCart";
import { renderWithCart, screen } from "@/test/renderWithCart";
import { CartLink } from "./CartLink";

const unePanierDe = (quantity: number): string =>
  JSON.stringify([
    { productId: 1, sku: "A", name: "A", brand: "A", priceCents: 100, currency: "EUR", quantity },
  ]);

describe("CartLink", () => {
  beforeEach(() => window.localStorage.clear());

  it("mène au panier", () => {
    renderWithCart(<CartLink />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/panier");
  });

  it("dit « vide » plutôt que « 0 article » aux lecteurs d'écran", () => {
    renderWithCart(<CartLink />);
    expect(screen.getByRole("link")).toHaveAccessibleName("Panier, vide");
  });

  it("accorde le pluriel", async () => {
    window.localStorage.setItem(CLE_STOCKAGE, unePanierDe(1));
    renderWithCart(<CartLink />);
    expect(await screen.findByRole("link", { name: "Panier, 1 article" })).toBeInTheDocument();
  });
});
