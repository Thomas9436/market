import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { RankedBars } from "./RankedBars";

describe("RankedBars", () => {
  it("écrit libellé, valeur et détail de chaque ligne, dans l'ordre reçu", () => {
    renderWithTheme(
      <RankedBars
        titre="Canaux"
        lignes={[
          { cle: "WEB", libelle: "Site web", valeur: 300, etiquette: "3,00 €", detail: "60 %" },
          { cle: "APP", libelle: "Application", valeur: 200, etiquette: "2,00 €" },
        ]}
      />,
    );
    const lignes = screen.getAllByRole("listitem");
    expect(lignes).toHaveLength(2);
    expect(lignes[0]).toHaveTextContent("Site web · 60 %3,00 €");
    expect(lignes[1]).toHaveTextContent("Application2,00 €");
    expect(screen.getByRole("list", { name: "Canaux" })).toBeInTheDocument();
  });

  it("annonce l'absence de données", () => {
    renderWithTheme(<RankedBars titre="Canaux" lignes={[]} vide="Aucune vente." />);
    expect(screen.getByText("Aucune vente.")).toBeInTheDocument();
  });
});
