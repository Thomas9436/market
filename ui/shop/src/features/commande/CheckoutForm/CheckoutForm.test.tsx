import userEvent from "@testing-library/user-event";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { CheckoutForm } from "./CheckoutForm";

const proprietes = {
  totalCents: 3990,
  currency: "EUR",
  onSubmit: jest.fn(),
};

describe("CheckoutForm", () => {
  it("ne demande AUCUNE identité : c'est la session qui dit qui commande", () => {
    renderWithTheme(<CheckoutForm {...proprietes} />);

    // Le champ « Référence client » (CUS-0000001) a disparu : personne n'a
    // cette référence, et la deviner laissait commander au nom d'un autre
    // (ADR-015).
    expect(screen.queryByLabelText(/Référence client/)).not.toBeInTheDocument();
    expect(screen.queryByText(/CUS-/)).not.toBeInTheDocument();
  });

  it("commande en un clic, et transmet les champs de livraison nettoyés", async () => {
    const utilisateur = userEvent.setup({ delay: null });
    const onSubmit = jest.fn();
    renderWithTheme(<CheckoutForm {...proprietes} onSubmit={onSubmit} />);

    await utilisateur.type(screen.getByLabelText(/Ville de livraison/), " Lyon ");
    await utilisateur.type(screen.getByLabelText(/Région de livraison/), "Auvergne");
    await utilisateur.click(screen.getByRole("button", { name: /Commander/ }));

    expect(onSubmit).toHaveBeenCalledWith({
      shippingCity: "Lyon",
      shippingRegion: "Auvergne",
    });
  });

  it("commande même sans adresse : le Stock choisira l'entrepôt", async () => {
    const utilisateur = userEvent.setup({ delay: null });
    const onSubmit = jest.fn();
    renderWithTheme(<CheckoutForm {...proprietes} onSubmit={onSubmit} />);

    await utilisateur.click(screen.getByRole("button", { name: /Commander/ }));

    expect(onSubmit).toHaveBeenCalledWith({ shippingCity: "", shippingRegion: "" });
  });

  it("dit au nom de qui la commande part", () => {
    renderWithTheme(<CheckoutForm {...proprietes} acheteur="Alice Analyste" />);
    expect(screen.getByText(/Alice Analyste/)).toBeInTheDocument();
  });

  it("affiche le total sur le bouton d'action", () => {
    renderWithTheme(<CheckoutForm {...proprietes} totalCents={123456} />);
    expect(
      screen.getByRole("button", { name: /Commander/ }).textContent?.replace(/\s| | /g, ""),
    ).toBe("Commander·1234,56€");
  });

  it("montre le refus de la plateforme tel qu'il est, sans le maquiller", () => {
    renderWithTheme(
      <CheckoutForm {...proprietes} errorMessage="Paiement refusé : montant au-dessus de 200 €." />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/au-dessus de 200/);
  });

  it("bloque le double envoi pendant que la commande part", () => {
    renderWithTheme(<CheckoutForm {...proprietes} submitting />);

    const bouton = screen.getByRole("button");
    expect(bouton).toBeDisabled();
    expect(bouton).toHaveAttribute("aria-busy", "true");
  });

});
