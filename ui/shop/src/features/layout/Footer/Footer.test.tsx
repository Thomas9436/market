import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { Footer } from "./Footer";

describe("Footer", () => {
  it("affiche le nombre réel de références quand il est connu", () => {
    renderWithTheme(<Footer productCount={288} />);
    expect(screen.getByText("288 références")).toBeInTheDocument();
  });

  it("n'invente aucun chiffre quand il est inconnu", () => {
    renderWithTheme(<Footer />);
    expect(screen.getByText("Références")).toBeInTheDocument();
    expect(screen.queryByText(/\d+ références/)).not.toBeInTheDocument();
  });

  it("ne pose aucun lien mort", () => {
    renderWithTheme(<Footer productCount={10} />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("est un repère de page identifiable", () => {
    renderWithTheme(<Footer />);
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
  });
});
