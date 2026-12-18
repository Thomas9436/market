import { fireEvent, renderWithTheme, screen } from "@/test/renderWithTheme";
import type { StockProduit } from "@/hooks/useStockProduit.types";
import { REASSORT_RAPIDE, StockAdjust } from "./StockAdjust";
import type { StockAdjustProps } from "./StockAdjust.types";

const STOCK: StockProduit = {
  productId: 6,
  quantity: 10,
  reserved: 5,
  available: 5,
  safetyStock: 25,
  lowSomewhere: true,
  warehouses: [
    { warehouseId: 1, quantity: 3, reserved: 3, available: 0, safetyStock: 5, version: 4, updatedAt: "2026-12-12T10:00:00Z" },
    { warehouseId: 3, quantity: 7, reserved: 2, available: 5, safetyStock: 5, version: 9, updatedAt: "2026-12-12T10:00:00Z" },
  ],
};

function rendre(props: Partial<StockAdjustProps> = {}) {
  const onAjuster = jest.fn();
  const onChoisir = jest.fn();
  renderWithTheme(
    <StockAdjust
      enTension={[{ productId: 6, libelle: "Montre connectée Pulse", disponible: 5 }]}
      codesEntrepots={{ 1: "WH-PAR-N", 3: "WH-LIL" }}
      produitChoisi={6}
      onChoisir={onChoisir}
      stock={STOCK}
      chargement={false}
      envoi={false}
      onAjuster={onAjuster}
      {...props}
    />,
  );
  return { onAjuster, onChoisir };
}

describe("StockAdjust", () => {
  it("propose en un clic les produits que le flux signale en tension", () => {
    const { onChoisir } = rendre({ produitChoisi: undefined, stock: undefined });
    fireEvent.click(screen.getByRole("button", { name: /Montre connectée Pulse/ }));
    expect(onChoisir).toHaveBeenCalledWith(6);
  });

  it("affiche le stock par entrepôt, avec le code de l'entrepôt", () => {
    rendre();
    expect(screen.getByText("WH-PAR-N")).toBeInTheDocument();
    expect(screen.getByText("WH-LIL")).toBeInTheDocument();
  });

  it("le réassort rapide envoie la NOUVELLE quantité absolue, avec la ligne lue (sa version)", () => {
    const { onAjuster } = rendre();
    fireEvent.click(screen.getAllByRole("button", { name: `+${REASSORT_RAPIDE}` })[1]!);
    expect(onAjuster).toHaveBeenCalledWith(
      expect.objectContaining({ warehouseId: 3, version: 9 }),
      7 + REASSORT_RAPIDE,
      "RESTOCK",
    );
  });

  it("envoie la quantité saisie avec le motif choisi", () => {
    const { onAjuster } = rendre();
    fireEvent.change(screen.getByLabelText("Motif"), { target: { value: "ADJUSTMENT" } });
    fireEvent.change(screen.getByLabelText("Nouvelle quantité, entrepôt 1"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Enregistrer" })[0]!);
    expect(onAjuster).toHaveBeenCalledWith(
      expect.objectContaining({ warehouseId: 1 }),
      12,
      "ADJUSTMENT",
    );
  });

  it("affiche le 403 rendu par l'API Stock, sans le maquiller", () => {
    rendre({ erreur: { status: 403, message: "Rôle requis : admin, logistics, service_account." } });
    expect(screen.getByRole("alert")).toHaveTextContent("Refusé par l'API Stock (403)");
  });
});
