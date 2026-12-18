import { renderWithTheme, screen, within } from "@/test/renderWithTheme";
import type { OrderDetailRow, OrderJourney as Parcours } from "@/services/dashboard.types";
import { OrderJourney, ecart } from "./OrderJourney";

const COMMANDE: OrderDetailRow = {
  orderId: 130_001,
  orderRef: "ORD-00130001",
  customerRef: "CUS-0000001",
  status: "PAID",
  channel: "WEB",
  itemCount: 2,
  totalCents: 9_200,
  createdAt: "2026-12-12T16:00:00.000Z",
  statusHistory: [
    { fromStatus: null, toStatus: "PENDING", changedAt: "2026-12-12T16:00:00.000Z" },
    { fromStatus: "PENDING", toStatus: "STOCK_RESERVED", changedAt: "2026-12-12T16:00:00.200Z" },
    { fromStatus: "STOCK_RESERVED", toStatus: "PAID", changedAt: "2026-12-12T16:00:00.500Z" },
  ],
};

const PARCOURS: Parcours = {
  orderRef: "ORD-00130001",
  checkedAt: "2026-12-12T16:02:00Z",
  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
  duplicatesKept: 1,
  events: [
    { eventId: "e1", eventType: "order_created", occurredAt: "2026-12-12T16:00:00.000Z", kafkaPartition: 2, kafkaOffset: 41, kafkaTimestamp: "2026-12-12T16:00:00.800Z", ingestedAt: "2026-12-12T16:00:12.800Z" },
    { eventId: "e2", eventType: "order_paid", occurredAt: "2026-12-12T16:00:00.500Z", kafkaPartition: 2, kafkaOffset: 42, kafkaTimestamp: "2026-12-12T16:00:01.000Z", ingestedAt: "2026-12-12T16:00:12.800Z" },
  ],
  registries: { created: { present: true, eventId: "e1", kafkaOffset: 41 }, paid: { present: true, eventId: "e2", kafkaOffset: 42 } },
};

describe("OrderJourney", () => {
  it("raconte les quatre étapes avec leurs preuves et leurs délais", () => {
    renderWithTheme(<OrderJourney commande={COMMANDE} parcours={PARCOURS} lienTrace={(id) => `https://grafana/${id}`} />);
    const etapes = within(screen.getByRole("list", { name: "Parcours de la commande" })).getAllByRole("listitem");
    expect(etapes).toHaveLength(4);
    expect(etapes[0]).toHaveTextContent("saga complète en 0,5 s");
    expect(etapes[1]).toHaveTextContent("p2 · offset 41");
    expect(etapes[1]).toHaveTextContent("délai outbox → Kafka 0,8 s");
    expect(etapes[2]).toHaveTextContent("délai Kafka → Spark 12 s");
    expect(etapes[2]).toHaveTextContent("doublons gardés en raw 1");
    expect(etapes[3]).toHaveTextContent("chiffres du jour (payée)comptée");
    expect(screen.getByRole("link", { name: /Ouvrir la trace/ })).toHaveAttribute(
      "href",
      "https://grafana/4bf92f3577b34da6a3ce929d0e0e4736",
    );
  });

  it("dit qu'une commande du jeu de données n'est jamais passée par Kafka", () => {
    renderWithTheme(<OrderJourney commande={COMMANDE} parcours={{ ...PARCOURS, checkedAt: "2026-12-13T16:00:00Z", events: [], traceId: null, registries: { created: { present: false }, paid: { present: false } } }} />);
    expect(screen.getByText(/jamais passée par Kafka/)).toBeInTheDocument();
    expect(screen.getAllByText("sans objet")).toHaveLength(3);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("montre une commande passée pendant une coupure du flux comme en attente, pas comme une donnée du générateur", () => {
    renderWithTheme(
      <OrderJourney commande={COMMANDE} parcours={{ ...PARCOURS, events: [], traceId: null, registries: { created: { present: false }, paid: { present: false } } }} />,
    );
    expect(screen.queryByText(/jamais passée par Kafka/)).toBeNull();
    expect(screen.getByText(/reprendra à son checkpoint/)).toBeInTheDocument();
    expect(screen.getAllByText("en attente")).toHaveLength(3);
  });

  it("montre une commande pas encore ingérée comme en attente", () => {
    renderWithTheme(
      <OrderJourney commande={COMMANDE} parcours={{ ...PARCOURS, registries: { created: { present: false }, paid: { present: false } } }} />,
    );
    const etapes = within(screen.getByRole("list", { name: "Parcours de la commande" })).getAllByRole("listitem");
    expect(etapes[3]).toHaveTextContent("en attente");
    expect(etapes[3]).toHaveTextContent("pas encore");
  });
});

describe("ecart", () => {
  it("écrit un délai lisible et ne devine rien sans les deux instants", () => {
    expect(ecart("2026-12-12T16:00:00Z", "2026-12-12T16:03:10Z")).toBe("3 min");
    expect(ecart(null, "2026-12-12T16:00:00Z")).toBe("—");
  });
});
