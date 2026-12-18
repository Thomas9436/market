import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { unProduit } from "@/test/fixtures";
import { glypheFor } from "@/utils/productGlyph";
import { ProductVisual } from "./ProductVisual";

/** Les 22 sous-catégories réellement présentes dans le catalogue généré. */
const SOUS_CATEGORIES_DU_CATALOGUE = [
  "Batterie externe",
  "Chargeur rapide",
  "Coque de protection",
  "Câble USB-C",
  "Casque audio",
  "Enceinte Bluetooth",
  "Écouteurs sans fil",
  "Écouteurs sport",
  "Sac à dos",
  "Sacoche ordinateur",
  "Valise cabine",
  "Boots",
  "Chaussures de running",
  "Sandales",
  "Sneakers",
  "Ampoule connectée",
  "Caméra de sécurité",
  "Prise connectée",
  "Thermostat connecté",
  "Bague connectée",
  "Bracelet d'activité",
  "Montre connectée",
];

describe("ProductVisual", () => {
  it("dessine l'objet quand la sous-catégorie est connue", () => {
    renderWithTheme(<ProductVisual product={unProduit({ subcategory: "Montre connectée" })} />);
    expect(screen.getByTestId("product-glyph")).toBeInTheDocument();
  });

  it("a un dessin pour chaque sous-catégorie du catalogue", () => {
    const sansDessin = SOUS_CATEGORIES_DU_CATALOGUE.filter((s) => !glypheFor(s));
    expect(sansDessin).toEqual([]);
  });

  it("se rabat sur le monogramme de la marque sans sous-catégorie connue", () => {
    renderWithTheme(
      <ProductVisual product={unProduit({ brand: "Nomad", subcategory: "Objet inconnu" })} />,
    );
    expect(screen.queryByTestId("product-glyph")).not.toBeInTheDocument();
    expect(screen.getByText("N")).toBeInTheDocument();
  });

  it("est décoratif : masqué aux lecteurs d'écran", () => {
    renderWithTheme(<ProductVisual product={unProduit()} />);
    expect(screen.getByTestId("product-visual")).toHaveAttribute("aria-hidden", "true");
  });

  it("donne un filtre de grain unique à chaque instance", () => {
    renderWithTheme(
      <>
        <ProductVisual product={unProduit({ productId: 1 })} />
        <ProductVisual product={unProduit({ productId: 2 })} />
      </>,
    );
    const ids = Array.from(document.querySelectorAll("filter")).map((f) => f.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("se rabat sur le nom du produit quand la marque est vide", () => {
    renderWithTheme(
      <ProductVisual product={unProduit({ brand: "", name: "Platine", subcategory: null })} />,
    );
    expect(screen.getByText("P")).toBeInTheDocument();
  });
});
