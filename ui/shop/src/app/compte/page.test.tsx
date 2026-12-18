import { installerFetch, renderWithSession, screen, unProfil, waitFor } from "@/test/renderWithSession";
import type { OrderSummary } from "@/services/orders.types";
import ComptePage from "./page";

function uneCommande(surcharge: Partial<OrderSummary> = {}): OrderSummary {
  return {
    orderId: 1,
    orderRef: "ORD-00000001",
    createdAt: "2026-12-10T10:00:00.000Z",
    status: "PAID",
    totalCents: 7400,
    itemCount: 1,
    channel: "WEB",
    customerRef: "CUS-0000001",
    customerDisplay: "Alice Analyste",
    shippingRegion: null,
    ...surcharge,
  };
}

describe("Page Mon compte", () => {
  it("affiche le profil, les rôles et les onglets servis par le serveur", async () => {
    installerFetch({
      "/api/auth/me": { status: 200, corps: { ...unProfil(), connected: true } },
      "/api/orders": { status: 200, corps: { items: [], total: 0 } },
    });

    renderWithSession(<ComptePage />);

    expect(await screen.findByText("Alice Analyste")).toBeInTheDocument();
    expect(screen.getByText("analyst@market.test")).toBeInTheDocument();
    expect(screen.getByText("analyst")).toBeInTheDocument();
    // Les onglets viennent d'`allowedTabs`, pas d'une liste écrite ici.
    expect(screen.getByText("Logistique")).toBeInTheDocument();
    expect(screen.queryByText("Observabilité")).not.toBeInTheDocument();
  });

  it("met en avant la commande en cours avec son avancement", async () => {
    installerFetch({
      "/api/auth/me": { status: 200, corps: { ...unProfil(), connected: true } },
      "/api/orders": {
        status: 200,
        corps: {
          items: [uneCommande(), uneCommande({ orderId: 2, orderRef: "ORD-2", status: "DELIVERED" })],
          total: 2,
        },
      },
    });

    renderWithSession(<ComptePage />);

    expect(await screen.findByText(/Commande en cours · ORD-00000001/)).toBeInTheDocument();
    // Une commande livrée n'est plus « en cours ».
    expect(screen.queryByText(/Commande en cours · ORD-2/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Avancement de la commande")).toBeInTheDocument();
  });

  it("invite à se connecter au lieu d'afficher une page vide", async () => {
    installerFetch({
      "/api/auth/me": { status: 200, corps: { connected: false } },
      "/api/orders": { status: 401, corps: {} },
    });

    renderWithSession(<ComptePage />);

    await waitFor(() =>
      expect(screen.getByRole("link", { name: /se connecter/i })).toBeInTheDocument(),
    );
    expect(screen.queryByText(/Mes commandes/)).not.toBeInTheDocument();
  });
});
