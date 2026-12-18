import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { ConversionFunnel } from "./ConversionFunnel";

const ETAPES = [
  { libelle: "Sessions closes", valeur: 200, detail: "fenêtre de session fermée" },
  { libelle: "Avec panier", valeur: 50, detail: "au moins un ajout" },
  { libelle: "Passage en caisse", valeur: 20, detail: "formulaire ouvert" },
];

describe("ConversionFunnel", () => {
  it("rapporte chaque étape à la première", () => {
    renderWithTheme(<ConversionFunnel etapes={ETAPES} />);
    expect(screen.getByText("200 · 100,0 %")).toBeInTheDocument();
    expect(screen.getByText("50 · 25,0 %")).toBeInTheDocument();
    expect(screen.getByText("20 · 10,0 %")).toBeInTheDocument();
  });

  it("n'affiche rien quand la première étape est vide (division par zéro)", () => {
    const { container } = renderWithTheme(
      <ConversionFunnel etapes={[{ libelle: "Sessions", valeur: 0, detail: "—" }]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
