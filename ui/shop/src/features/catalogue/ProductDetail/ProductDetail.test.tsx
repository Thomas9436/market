import { unProduit } from "@/test/fixtures";
import { renderWithCart as renderWithTheme, screen } from "@/test/renderWithCart";
import { ProductDetail } from "./ProductDetail";

const normalise = (s: string): string => s.replace(/ | /g, " ");
const dispo = { level: "in-stock" as const, available: 420 };

describe("ProductDetail", () => {
  it("affiche le titre en h1, la référence et le prix", () => {
    renderWithTheme(
      <ProductDetail product={unProduit({ priceCents: 24990 })} availability={dispo} />,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Casque audio Aria X" })).toBeInTheDocument();
    expect(screen.getByText("Référence AUD-ARI-00042")).toBeInTheDocument();
    expect(normalise(screen.getByText(/249,90/).textContent ?? "")).toBe("249,90 €");
  });

  it("affiche la disponibilité réelle venue du Stock", () => {
    renderWithTheme(<ProductDetail product={unProduit()} availability={dispo} />);
    expect(screen.getByText("En stock, expédition rapide")).toBeInTheDocument();
  });

  it("adapte le bouton et la note quand le produit est épuisé", () => {
    renderWithTheme(
      <ProductDetail
        product={unProduit()}
        availability={{ level: "out-of-stock", available: 0 }}
      />,
    );

    expect(screen.getByRole("button", { name: "Produit épuisé" })).toBeDisabled();
    expect(screen.getByText("Ce produit n'est plus disponible en entrepôt.")).toBeInTheDocument();
  });

  it("traduit les clés connues et rend lisibles les autres", () => {
    renderWithTheme(
      <ProductDetail
        product={unProduit({
          attributes: { max_power_w: 100, couleur: "Noir", screen_size: 6.1, sans_fil: true },
        })}
        availability={dispo}
      />,
    );

    // Clé connue du catalogue : libellé français.
    expect(screen.getByText("Puissance maximale (W)")).toBeInTheDocument();
    // Clé inconnue : on la rend lisible au lieu de la cacher.
    expect(screen.getByText("Screen size")).toBeInTheDocument();
    expect(screen.getByText("Couleur")).toBeInTheDocument();
    expect(screen.getByText("Noir")).toBeInTheDocument();
    expect(screen.getByText("Oui")).toBeInTheDocument();
  });

  it("joint les valeurs de type tableau", () => {
    renderWithTheme(
      <ProductDetail
        product={unProduit({ attributes: { vitesses: [33, 45] } })}
        availability={dispo}
      />,
    );
    expect(screen.getByText("33, 45")).toBeInTheDocument();
  });

  it("n'affiche pas la section caractéristiques quand elle est vide", () => {
    renderWithTheme(
      <ProductDetail product={unProduit({ attributes: {} })} availability={dispo} />,
    );
    expect(screen.queryByRole("heading", { name: "Caractéristiques" })).not.toBeInTheDocument();
  });

  it("affiche les étiquettes du produit", () => {
    renderWithTheme(
      <ProductDetail product={unProduit({ tags: ["audio", "promo"] })} availability={dispo} />,
    );
    expect(screen.getByRole("list", { name: "Étiquettes" })).toBeInTheDocument();
    expect(screen.getByText("promo")).toBeInTheDocument();
  });

  it("omet la description absente", () => {
    renderWithTheme(
      <ProductDetail product={unProduit({ description: null })} availability={dispo} />,
    );
    expect(screen.queryByText("Casque de test.")).not.toBeInTheDocument();
  });
});
