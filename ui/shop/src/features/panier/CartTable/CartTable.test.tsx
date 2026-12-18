import userEvent from "@testing-library/user-event";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import type { LignePanier } from "@/utils/panier";
import { CartTable } from "./CartTable";

const ligne = (surcharge: Partial<LignePanier> = {}): LignePanier => ({
  productId: 42,
  sku: "AUD-ARI-00042",
  name: "Casque audio Aria X",
  brand: "Aria",
  priceCents: 1995,
  currency: "EUR",
  quantity: 2,
  ...surcharge,
});

// Intl met des espaces insécables dans « 19,95 € » : on compare sans espaces
// plutôt que de deviner lequel.
const sansEspaces = (s: string): string => s.replace(/\s|\u00a0|\u202f/g, "");

describe("CartTable", () => {
  it("affiche le prix unitaire ET le total de la ligne", () => {
    renderWithTheme(
      <CartTable lignes={[ligne()]} onChangeQuantite={jest.fn()} onRetirer={jest.fn()} />,
    );

    expect(sansEspaces(screen.getByText(/l.unité/).textContent ?? "")).toContain("19,95€");
    expect(sansEspaces(screen.getByText(/39,90/).textContent ?? "")).toBe("39,90€");
  });

  it("renvoie vers la fiche produit", () => {
    renderWithTheme(
      <CartTable lignes={[ligne()]} onChangeQuantite={jest.fn()} onRetirer={jest.fn()} />,
    );
    expect(screen.getByRole("link", { name: "Casque audio Aria X" })).toHaveAttribute(
      "href",
      "/produit/42",
    );
  });

  it("remonte la nouvelle quantité, sans la calculer elle-même", async () => {
    const utilisateur = userEvent.setup();
    const onChangeQuantite = jest.fn();
    renderWithTheme(
      <CartTable lignes={[ligne()]} onChangeQuantite={onChangeQuantite} onRetirer={jest.fn()} />,
    );

    await utilisateur.click(
      screen.getByRole("button", { name: /Augmenter la quantité de Casque/ }),
    );
    expect(onChangeQuantite).toHaveBeenCalledWith(42, 3);
  });

  it("empêche de descendre sous 1 : on retire explicitement", () => {
    renderWithTheme(
      <CartTable
        lignes={[ligne({ quantity: 1 })]}
        onChangeQuantite={jest.fn()}
        onRetirer={jest.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Diminuer la quantité/ })).toBeDisabled();
  });

  it("nomme chaque bouton « Retirer » par son produit", async () => {
    const utilisateur = userEvent.setup();
    const onRetirer = jest.fn();
    renderWithTheme(
      <CartTable
        lignes={[ligne(), ligne({ productId: 9, name: "Lampe Nord" })]}
        onChangeQuantite={jest.fn()}
        onRetirer={onRetirer}
      />,
    );

    await utilisateur.click(screen.getByRole("button", { name: "Retirer Lampe Nord du panier" }));
    expect(onRetirer).toHaveBeenCalledWith(9);
  });
});
