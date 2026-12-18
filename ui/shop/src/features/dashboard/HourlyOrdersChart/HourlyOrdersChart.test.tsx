import { screen } from "@testing-library/react";
import { renderWithTheme } from "@/test/renderWithTheme";
import { HourlyOrdersChart } from "./HourlyOrdersChart";

const PARIS = "Europe/Paris";

describe("HourlyOrdersChart", () => {
  it("dit qu'il ne s'est rien passé plutôt que de dessiner un graphique vide", () => {
    renderWithTheme(<HourlyOrdersChart heures={[]} timezone={PARIS} />);
    expect(screen.getByText(/aucune commande/i)).toBeInTheDocument();
  });

  it("rebouche les heures creuses ENTRE la première et la dernière", () => {
    renderWithTheme(
      <HourlyOrdersChart
        heures={[
          { hourStart: "2026-12-10T09:00:00+01:00", orderCount: 3 },
          { hourStart: "2026-12-10T12:00:00+01:00", orderCount: 5 },
        ]}
        timezone={PARIS}
      />,
    );

    // 09, 10, 11, 12 : quatre lignes dans le tableau lisible.
    const lignes = screen.getAllByRole("row");
    expect(lignes).toHaveLength(5); // en-tête + 4 heures
    // Le total reste celui des commandes réellement vues.
    expect(screen.getByText(/8 commande\(s\) au total/)).toBeInTheDocument();
  });

  it("n'invente aucune heure avant la première ni après la dernière", () => {
    renderWithTheme(
      <HourlyOrdersChart
        heures={[{ hourStart: "2026-12-10T21:00:00+01:00", orderCount: 10 }]}
        timezone={PARIS}
      />,
    );
    // Une seule heure reçue : une seule heure affichée. Le flux ne couvre que
    // depuis la mise en route de Kafka, afficher « 0 » ailleurs serait faux.
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });
});
