import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { unProduit } from "@/test/fixtures";
import { ProductCard } from "./ProductCard";

const normalise = (s: string): string => s.replace(/ | /g, " ");

describe("ProductCard", () => {
  it("affiche marque, nom et prix formaté depuis les centimes", () => {
    renderWithTheme(<ProductCard product={unProduit({ priceCents: 1995 })} />);

    expect(screen.getByRole("heading", { level: 3, name: "Casque audio Aria X" })).toBeInTheDocument();
    expect(screen.getByText("Aria")).toBeInTheDocument();
    expect(normalise(screen.getByText(/19,95/).textContent ?? "")).toBe("19,95 €");
  });

  it("est un seul lien pour toute la tuile, décrit pour le clavier", () => {
    renderWithTheme(<ProductCard product={unProduit({ productId: 108 })} />);

    const liens = screen.getAllByRole("link");
    expect(liens).toHaveLength(1);
    expect(liens[0]).toHaveAttribute("href", "/produit/108");
    expect(liens[0]).toHaveAccessibleName(/Casque audio Aria X, Aria, 19,95/);
  });

  it("affiche la note quand elle existe", () => {
    renderWithTheme(<ProductCard product={unProduit({ rating: { average: 4.25, count: 18 } })} />);
    expect(screen.getByText("Note 4.3 sur 5, 18 avis")).toBeInTheDocument();
  });

  it("n'affiche aucune note quand il n'y en a pas", () => {
    renderWithTheme(<ProductCard product={unProduit({ rating: null })} />);
    expect(screen.queryByText(/sur 5/)).not.toBeInTheDocument();
  });

  it("porte un visuel décoratif de remplacement", () => {
    renderWithTheme(<ProductCard product={unProduit()} />);
    expect(screen.getByTestId("product-visual")).toHaveAttribute("aria-hidden", "true");
  });
});
