import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { Card } from "./Card";

describe("Card", () => {
  it("affiche titre, sous-titre et contenu", () => {
    renderWithTheme(
      <Card title="Casque Aria X" subtitle="Aria · Audio">
        <span>19,95 €</span>
      </Card>,
    );

    expect(screen.getByRole("heading", { level: 3, name: "Casque Aria X" })).toBeInTheDocument();
    expect(screen.getByText("Aria · Audio")).toBeInTheDocument();
    expect(screen.getByText("19,95 €")).toBeInTheDocument();
  });

  it("devient un lien accessible quand href est fourni", () => {
    renderWithTheme(<Card title="Casque Aria X" href="/produit/42" />);

    const lien = screen.getByRole("link", { name: "Casque Aria X" });
    expect(lien).toHaveAttribute("href", "/produit/42");
  });

  it("n'imbrique pas les actions dans le lien (HTML valide)", () => {
    renderWithTheme(
      <Card title="Produit" href="/produit/1" actions={<button type="button">Ajouter</button>} />,
    );

    const lien = screen.getByRole("link", { name: "Produit" });
    const bouton = screen.getByRole("button", { name: "Ajouter" });
    expect(lien).not.toContainElement(bouton);
  });

  it("n'est pas un lien sans href", () => {
    renderWithTheme(<Card title="Statique" />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
