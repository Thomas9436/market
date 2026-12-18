import userEvent from "@testing-library/user-event";
import { unProduit } from "@/test/fixtures";
import { renderWithCart, screen } from "@/test/renderWithCart";
import { CLE_STOCKAGE } from "@/hooks/useCart";
import { AddToCart } from "./AddToCart";

describe("AddToCart", () => {
  beforeEach(() => window.localStorage.clear());

  it("ajoute la quantité choisie au panier", async () => {
    const utilisateur = userEvent.setup();
    renderWithCart(<AddToCart product={unProduit({ productId: 7 })} available={50} />);

    await utilisateur.click(screen.getByRole("button", { name: "Augmenter la quantité" }));
    await utilisateur.click(screen.getByRole("button", { name: "Ajouter au panier" }));

    expect(await screen.findByText(/Ajouté au panier/)).toBeInTheDocument();
    const panier = JSON.parse(window.localStorage.getItem(CLE_STOCKAGE) ?? "[]");
    expect(panier).toEqual([expect.objectContaining({ productId: 7, quantity: 2 })]);
  });

  it("ne laisse pas commander plus que ce que les entrepôts ont", async () => {
    const utilisateur = userEvent.setup();
    renderWithCart(<AddToCart product={unProduit()} available={2} />);

    const plus = screen.getByRole("button", { name: "Augmenter la quantité" });
    await utilisateur.click(plus);
    expect(screen.getByText("2")).toBeInTheDocument();

    expect(plus).toBeDisabled();
    expect(screen.getByText("2 pièces disponibles.")).toBeInTheDocument();
  });

  it("annonce un produit épuisé sans proposer de l'ajouter", () => {
    renderWithCart(<AddToCart product={unProduit()} soldOut available={0} />);

    expect(screen.getByRole("button", { name: "Produit épuisé" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Ajouter au panier" })).not.toBeInTheDocument();
  });

  it("explique le refus quand le panier atteint 50 articles", async () => {
    window.localStorage.setItem(
      CLE_STOCKAGE,
      JSON.stringify([
        {
          productId: 1,
          sku: "A",
          name: "A",
          brand: "A",
          priceCents: 100,
          currency: "EUR",
          quantity: 50,
        },
      ]),
    );
    const utilisateur = userEvent.setup();
    renderWithCart(<AddToCart product={unProduit({ productId: 2 })} available={10} />);

    await utilisateur.click(screen.getByRole("button", { name: "Ajouter au panier" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/50 articles/);
  });
});
