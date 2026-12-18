import { renderWithCart, screen } from "@/test/renderWithCart";
import { Header } from "./Header";

describe("Header", () => {
  beforeEach(() => window.localStorage.clear());

  it("ramène à l'accueil par le logotype", () => {
    renderWithCart(<Header />);
    expect(screen.getByRole("link", { name: /retour à l'accueil/ })).toHaveAttribute("href", "/");
  });

  it("expose une navigation nommée", () => {
    renderWithCart(<Header />);
    expect(screen.getByRole("navigation", { name: "Navigation principale" })).toBeInTheDocument();
  });

  it("offre un lien d'évitement vers le contenu, en première position", () => {
    renderWithCart(<Header />);

    const liens = screen.getAllByRole("link");
    expect(liens[0]).toHaveAccessibleName("Aller au contenu");
    expect(liens[0]).toHaveAttribute("href", "#contenu");
  });

  it("mène au panier et annonce qu'il est vide", () => {
    renderWithCart(<Header />);

    const panier = screen.getByRole("link", { name: "Panier, vide" });
    expect(panier).toHaveAttribute("href", "/panier");
  });

  it("annonce le nombre d'articles du panier enregistré", async () => {
    window.localStorage.setItem(
      "market.panier.v1",
      JSON.stringify([
        { productId: 42, sku: "A", name: "A", brand: "A", priceCents: 100, currency: "EUR", quantity: 3 },
      ]),
    );
    renderWithCart(<Header />);

    // Le panier est relu après le premier rendu : la pastille se met à jour.
    expect(await screen.findByRole("link", { name: "Panier, 3 articles" })).toBeInTheDocument();
  });
});
