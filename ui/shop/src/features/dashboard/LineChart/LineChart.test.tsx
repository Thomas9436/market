import { act } from "react";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { LineChart } from "./LineChart";
import { couleurSerie } from "./palette";

const SERIES = [
  { cle: "a", libelle: "orders-service", couleur: "#257de0", points: [{ t: 0, v: 1 }, { t: 60_000, v: null }, { t: 120_000, v: 3 }] },
  { cle: "b", libelle: "stock-service", couleur: "#f47230", points: [{ t: 0, v: 2 }, { t: 60_000, v: 4 }, { t: 120_000, v: 1 }] },
];

const rendre = (props: Partial<React.ComponentProps<typeof LineChart>> = {}) =>
  renderWithTheme(
    <LineChart
      titre="Débit"
      series={SERIES}
      formatValeur={(v) => `${v} req/s`}
      formatInstant={(t) => `t${t / 60_000}`}
      {...props}
    />,
  );

describe("LineChart", () => {
  it("nomme chaque série dans une légende quand il y en a plusieurs", () => {
    rendre();
    expect(screen.getByText("orders-service", { selector: "li" })).toBeInTheDocument();
    expect(screen.getByText("stock-service", { selector: "li" })).toBeInTheDocument();
  });

  it("ne met pas de légende pour une seule série", () => {
    const { container } = rendre({ series: [SERIES[1]!] });
    expect(container.querySelector("ul")).toBeNull();
  });

  it("gradue l'axe jusqu'à un plafond rond, à partir de zéro", () => {
    rendre();
    expect(screen.getByText("5 req/s")).toBeInTheDocument();
    expect(screen.getByText("0 req/s")).toBeInTheDocument();
  });

  it("coupe la courbe sur un point sans mesure au lieu de le tracer à zéro", () => {
    const { container } = rendre();
    const chemin = container.querySelectorAll("path")[0]?.getAttribute("d") ?? "";
    expect(chemin.match(/M/g)).toHaveLength(2);
  });

  it("donne les valeurs exactes dans un tableau, « — » pour un trou", () => {
    rendre();
    expect(screen.getByRole("table", { name: "Débit" })).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("affiche une infobulle de toutes les séries au survol", () => {
    const { container } = rendre();
    const zone = container.querySelector("svg")!.parentElement!;
    zone.getBoundingClientRect = () => ({ left: 0, width: 100, top: 0, height: 200 }) as DOMRect;
    // jsdom n'a pas de PointerEvent : un MouseEvent du même type porte clientX.
    act(() => {
      zone.dispatchEvent(new MouseEvent("pointermove", { clientX: 99, bubbles: true }));
    });
    const bulle = screen.getByRole("status");
    expect(bulle).toHaveTextContent("t2");
    expect(bulle).toHaveTextContent("3 req/s");
    expect(bulle).toHaveTextContent("1 req/s");
  });

  it("dit qu'il n'y a rien à tracer plutôt que de dessiner un cadre vide", () => {
    rendre({ series: [], vide: "Rien à montrer." });
    expect(screen.getByText("Rien à montrer.")).toBeInTheDocument();
  });
});

describe("couleurSerie", () => {
  it("suit l'entité, pas son rang, et ne recycle jamais une teinte", () => {
    const ordre = ["gateway", "orders-service"];
    expect(couleurSerie("orders-service", ordre, false)).toBe("#f47230");
    expect(couleurSerie("inconnu", ordre, false)).toBe("#8c8c8c");
    expect(couleurSerie("gateway", ordre, true)).toBe("#338ced");
  });
});
