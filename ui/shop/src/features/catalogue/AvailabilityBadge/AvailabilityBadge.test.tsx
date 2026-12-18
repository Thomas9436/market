import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { AvailabilityBadge } from "./AvailabilityBadge";

describe("AvailabilityBadge", () => {
  it("annonce un stock confortable", () => {
    renderWithTheme(<AvailabilityBadge availability={{ level: "in-stock", available: 420 }} />);
    expect(screen.getByText("En stock, expédition rapide")).toBeInTheDocument();
  });

  it("donne le nombre restant en stock faible", () => {
    renderWithTheme(<AvailabilityBadge availability={{ level: "low", available: 3 }} />);
    expect(screen.getByText("Dernières pièces — 3 disponibles")).toBeInTheDocument();
  });

  it("annonce une rupture", () => {
    renderWithTheme(<AvailabilityBadge availability={{ level: "out-of-stock", available: 0 }} />);
    expect(screen.getByText("Épuisé")).toBeInTheDocument();
  });

  it("n'affiche RIEN si le Stock n'a pas répondu (pas de mensonge)", () => {
    const { container } = renderWithTheme(
      <AvailabilityBadge availability={{ level: "unknown", available: null }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("montre une forme d'attente pendant le chargement", () => {
    renderWithTheme(
      <AvailabilityBadge availability={{ level: "unknown", available: null }} loading />,
    );
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
  });

  it("ne repose pas sur la couleur seule (pastille décorative)", () => {
    renderWithTheme(<AvailabilityBadge availability={{ level: "low", available: 2 }} />);
    expect(screen.getByText(/Dernières pièces/)).toBeInTheDocument();
  });
});
