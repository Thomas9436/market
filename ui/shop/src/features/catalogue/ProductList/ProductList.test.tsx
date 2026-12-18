import userEvent from "@testing-library/user-event";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { unProduit } from "@/test/fixtures";
import { ProductList } from "./ProductList";

const base = { products: [], total: 0, loading: false, onRetry: jest.fn() };

describe("ProductList", () => {
  it("affiche des squelettes et une seule annonce pendant le chargement", () => {
    renderWithTheme(<ProductList {...base} loading />);

    const grille = screen.getByRole("status", { name: "Chargement du catalogue" });
    expect(grille).toHaveAttribute("aria-busy", "true");
    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(4);
  });

  it("affiche l'erreur et permet de réessayer", async () => {
    const onRetry = jest.fn();
    renderWithTheme(<ProductList {...base} error="Catalogue indisponible." onRetry={onRetry} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Catalogue indisponible.");
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("explique l'absence de résultat en reprenant recherche et rubrique", () => {
    renderWithTheme(<ProductList {...base} searchText="zzz" category="Audio" />);
    expect(screen.getByRole("status")).toHaveTextContent("Rien ne correspond à « zzz » dans Audio.");
  });

  it("propose d'effacer les filtres quand il y en a", async () => {
    const onClearFilters = jest.fn();
    renderWithTheme(
      <ProductList {...base} category="Audio" onClearFilters={onClearFilters} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Effacer les filtres" }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("n'offre pas d'effacer des filtres inexistants", () => {
    renderWithTheme(<ProductList {...base} onClearFilters={jest.fn()} />);
    expect(screen.queryByRole("button", { name: "Effacer les filtres" })).not.toBeInTheDocument();
  });

  it("liste les produits et indique le total", () => {
    const products = [unProduit(), unProduit({ productId: 43, name: "Écouteurs Pulse" })];
    renderWithTheme(<ProductList {...base} products={products} total={57} />);

    expect(screen.getByText("57 produits")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Écouteurs Pulse" })).toBeInTheDocument();
  });

  it("propose de charger la suite tant qu'il reste des produits", async () => {
    const onLoadMore = jest.fn();
    renderWithTheme(
      <ProductList {...base} products={[unProduit()]} total={57} hasMore onLoadMore={onLoadMore} />,
    );

    expect(screen.getByText("1 affichés sur 57")).toBeInTheDocument();
    screen.getByRole("button", { name: "Voir plus de produits" }).click();
    expect(onLoadMore).toHaveBeenCalled();
  });
});
