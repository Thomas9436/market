import { renderWithTheme, screen } from "@/test/renderWithTheme";
import type { Order } from "@/services/orders.types";
import { OrderReceipt } from "./OrderReceipt";

const uneCommande = (surcharge: Partial<Order> = {}): Order => ({
  orderId: 130001,
  orderRef: "ORD-00130001",
  customerRef: "CUS-0000001",
  status: "PAID",
  channel: "WEB",
  itemCount: 1,
  totalCents: 3990,
  currency: "EUR",
  shippingCity: "Lyon",
  shippingRegion: "Auvergne",
  failureReason: null,
  createdAt: "2026-12-08T18:30:00.000Z",
  updatedAt: "2026-12-08T18:30:02.000Z",
  items: [
    {
      lineNo: 1,
      productId: 42,
      productNameSnapshot: "Casque audio Aria X",
      quantity: 2,
      unitPriceCents: 1995,
      lineTotalCents: 3990,
      warehouseId: 1,
    },
  ],
  ...surcharge,
});

describe("OrderReceipt", () => {
  it("met la référence de commande en titre de page", () => {
    renderWithTheme(<OrderReceipt order={uneCommande()} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Commande ORD-00130001" }),
    ).toBeInTheDocument();
  });

  it("détaille la ligne avec sa quantité, son prix unitaire et son entrepôt", () => {
    renderWithTheme(<OrderReceipt order={uneCommande()} />);

    expect(screen.getByText("Casque audio Aria X")).toBeInTheDocument();
    expect(screen.getByText(/entrepôt 1/)).toBeInTheDocument();
  });

  it("rassure explicitement quand le paiement est refusé : stock rendu, pas de débit", () => {
    renderWithTheme(
      <OrderReceipt
        order={uneCommande({ status: "PAYMENT_FAILED", failureReason: "amount_above_limit" })}
      />,
    );

    expect(screen.getByText("Paiement refusé")).toBeInTheDocument();
    // Deux fois : dans l'explication, et dans la frise qui dit que le
    // parcours s'est arrêté là.
    expect(screen.getAllByText(/stock réservé a été rendu/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Parcours interrompu/)).toBeInTheDocument();
    expect(screen.getByText(/plafond d'autorisation de 200/)).toBeInTheDocument();
  });

  it("affiche une raison inconnue telle quelle plutôt que de la taire", () => {
    renderWithTheme(
      <OrderReceipt order={uneCommande({ status: "CANCELLED", failureReason: "raison_inedite" })} />,
    );
    expect(screen.getByText("raison_inedite")).toBeInTheDocument();
  });

  it("n'affiche pas de bloc livraison quand rien n'a été saisi", () => {
    renderWithTheme(
      <OrderReceipt order={uneCommande({ shippingCity: null, shippingRegion: null })} />,
    );
    expect(screen.queryByRole("region", { name: "Livraison" })).not.toBeInTheDocument();
  });
});
