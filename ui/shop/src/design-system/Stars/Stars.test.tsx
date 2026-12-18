import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { Stars } from "./Stars";

describe("Stars", () => {
  it("affiche la note et le nombre d'avis", () => {
    renderWithTheme(<Stars value={4.25} count={18} />);
    expect(screen.getByText("4.3 (18)")).toBeInTheDocument();
  });

  it("énonce la note en clair pour un lecteur d'écran", () => {
    renderWithTheme(<Stars value={4.25} count={18} />);
    expect(screen.getByText("Note 4.3 sur 5, 18 avis")).toBeInTheDocument();
  });

  it("borne les valeurs hors échelle", () => {
    const { rerender } = renderWithTheme(<Stars value={9} />);
    expect(screen.getByText("5.0")).toBeInTheDocument();

    rerender(<Stars value={-3} />);
    expect(screen.getByText("0.0")).toBeInTheDocument();
  });

  it("omet le compteur quand il n'est pas fourni", () => {
    renderWithTheme(<Stars value={3} />);
    expect(screen.getByText("3.0")).toBeInTheDocument();
    expect(screen.queryByText(/\(/)).not.toBeInTheDocument();
  });
});
