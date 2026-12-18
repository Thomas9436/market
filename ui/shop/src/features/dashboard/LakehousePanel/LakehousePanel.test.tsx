import { fireEvent, renderWithTheme, screen, within } from "@/test/renderWithTheme";
import type { LakehouseOverview } from "@/services/dashboard.types";
import { LakehousePanel } from "./LakehousePanel";

const LAC: LakehouseOverview = {
  generatedAt: "2026-12-12T16:00:00Z",
  catalogGeneratedAt: "2026-12-12T15:00:00Z",
  zones: [
    { zone: "raw", rule: "Reçu tel quel.", datasets: 1 },
    { zone: "staging", rule: "Courriel pseudonymisé.", datasets: 0 },
    { zone: "curated", rule: "Validé.", datasets: 0 },
    { zone: "consumption", rule: "Prêt à servir.", datasets: 1 },
  ],
  datasets: [
    { path: "raw/postgres/customers", zone: "raw", format: "delta", description: "Clients", source: "PostgreSQL orders.customers", owner: "Commandes", job: "export.py", personalData: "oui — courriel en clair", state: "publiée", lastUpdatedAt: "2026-12-12T15:00:00Z", rows: 20000, deltaVersion: 2 },
    { path: "consumption/overview/sales-history.json", zone: "consumption", format: "json", description: "Historique", source: "gross-sales", owner: "Équipe data", job: "sales_history.py", personalData: "non — agrégats", state: "publié", lastUpdatedAt: "2026-12-12T15:00:00Z" },
  ],
  uncataloged: [],
  history: [
    { table: "curated/postgres/stock", latestVersion: 4, versions: [
      { version: 4, timestamp: "2026-12-12T15:00:00Z", operation: "WRITE", rowsWritten: 1800 },
      { version: 3, timestamp: "2026-12-11T15:00:00Z", operation: "WRITE", rowsWritten: 1800 },
    ] },
    { table: "staging/stock-live", latestVersion: 9, versions: [
      { version: 9, timestamp: "2026-12-12T15:59:00Z", operation: "MERGE", rowsWritten: null },
    ] },
  ],
};

describe("LakehousePanel", () => {
  it("montre les quatre zones et filtre le catalogue par zone", () => {
    renderWithTheme(<LakehousePanel lac={LAC} />);
    expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(3);
    expect(screen.getByText("consumption/overview/sales-history.json")).toBeInTheDocument();
    expect(screen.queryByText("raw/postgres/customers")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^raw/ }));
    expect(screen.getByText("raw/postgres/customers")).toBeInTheDocument();
  });

  it("signale les données personnelles d'après la fiche du catalogue", () => {
    renderWithTheme(<LakehousePanel lac={LAC} />);
    fireEvent.click(screen.getByRole("button", { name: /^raw/ }));
    const ligne = screen.getByText("raw/postgres/customers").closest("tr")!;
    expect(within(ligne).getByText("oui")).toBeInTheDocument();
  });

  it("donne les versions Delta et la lecture de la version précédente", () => {
    renderWithTheme(<LakehousePanel lac={LAC} />);
    const versions = screen.getByRole("list", { name: "Versions de curated/postgres/stock" });
    expect(within(versions).getAllByRole("listitem")).toHaveLength(2);
    expect(versions).toHaveTextContent("v4 · WRITE · 1 800 ligne(s)");
    expect(screen.getByText(/option\("versionAsOf", 3\)/)).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "staging/stock-live" } });
    expect(screen.getByRole("list", { name: "Versions de staging/stock-live" })).toHaveTextContent("v9 · MERGE");
  });

  it("alerte quand une table publiée n'a pas de fiche", () => {
    renderWithTheme(<LakehousePanel lac={{ ...LAC, uncataloged: ["staging/inconnue"] }} />);
    expect(screen.getByRole("status")).toHaveTextContent("staging/inconnue");
  });
});
