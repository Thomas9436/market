import { renderWithTheme, screen } from "@/test/renderWithTheme";
import type { ServicesTimeseries } from "@/services/dashboard.types";
import { ServicesCharts } from "./ServicesCharts";

const pts = (...v: (number | null)[]) => v.map((x, i) => ({ t: 1_800_000_000 + i * 15, v: x }));

const COURBES: ServicesTimeseries = {
  generatedAt: "2026-12-12T15:00:00Z",
  stepSeconds: 60,
  minutes: 15,
  throughput: [{ label: "orders-service", points: pts(1, 2) }, { label: "gateway", points: pts(3, 4) }],
  latencyP95: [{ label: "orders-service", points: pts(20, 30) }],
  gateway: [{ label: "5xx", points: pts(0, 1) }, { label: "2xx", points: pts(3, 3) }],
  resilience: [
    { label: "bulkhead payment-service", points: pts(0, 4) },
    { label: "circuit ouvert payment-service", points: pts(1, 1) },
    { label: "circuit ouvert stock-service", points: pts(0, 0) },
  ],
};

describe("ServicesCharts", () => {
  it("trace débit, latence, gateway et bulkhead sur quatre graphiques distincts", () => {
    renderWithTheme(<ServicesCharts courbes={COURBES} />);
    for (const titre of ["Débit par service", "Latence p95 par service", "Réponses de la gateway", "Résilience"]) {
      expect(screen.getByText(titre)).toBeInTheDocument();
    }
    expect(screen.getByText("5xx erreur serveur", { selector: "li" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Appels refusés par le bulkhead, par minute" })).toBeInTheDocument();
  });

  it("écrit l'état des circuits en clair, avec la durée d'ouverture", () => {
    renderWithTheme(<ServicesCharts courbes={COURBES} />);
    expect(screen.getByText("circuit payment-service : OUVERT · ouvert ~2 min")).toBeInTheDocument();
    expect(screen.getByText("circuit stock-service : fermé")).toBeInTheDocument();
  });

  it("annonce l'absence de refus du bulkhead", () => {
    renderWithTheme(<ServicesCharts courbes={{ ...COURBES, resilience: [] }} />);
    expect(screen.getByText(/Aucun refus du bulkhead/)).toBeInTheDocument();
  });
});
