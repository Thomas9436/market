import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { DashboardNav } from "./DashboardNav";

describe("DashboardNav", () => {
  it("n'affiche QUE les onglets autorisés par le serveur", () => {
    // Les droits d'un `analyst` : pas de Catalogue, pas d'Observabilité.
    renderWithTheme(<DashboardNav onglets={["overview", "orders", "logistics"]} />);

    expect(screen.getByRole("link", { name: "Vue d'ensemble" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Commandes" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Logistique" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Catalogue" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Observabilité" })).not.toBeInTheDocument();
  });

  it("garde l'ordre du cahier des charges, quel que soit l'ordre reçu", () => {
    renderWithTheme(<DashboardNav onglets={["observability", "catalog", "overview"]} />);

    const libelles = screen.getAllByRole("link").map((lien) => lien.textContent);
    expect(libelles).toEqual(["Vue d'ensemble", "Catalogue", "Observabilité"]);
  });

  it("marque l'onglet courant pour les lecteurs d'écran", () => {
    // Le doublet de `usePathname` (jest.setup.ts) renvoie "/" : aucun onglet ne
    // doit alors être marqué comme courant.
    renderWithTheme(<DashboardNav onglets={["overview"]} />);
    expect(screen.getByRole("link", { name: "Vue d'ensemble" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("n'affiche aucun onglet quand le serveur n'en autorise aucun", () => {
    // Cas réel : le compte technique `svc-shop` (`service_account`).
    renderWithTheme(<DashboardNav onglets={[]} />);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
