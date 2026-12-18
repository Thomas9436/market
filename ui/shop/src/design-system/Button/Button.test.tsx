import userEvent from "@testing-library/user-event";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { Button } from "./Button";

describe("Button", () => {
  it("affiche son libellé et répond au clic", async () => {
    const onClick = jest.fn();
    renderWithTheme(<Button onClick={onClick}>Ajouter au panier</Button>);

    await userEvent.click(screen.getByRole("button", { name: "Ajouter au panier" }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("est désactivé et signalé occupé pendant le chargement", async () => {
    const onClick = jest.fn();
    renderWithTheme(
      <Button loading onClick={onClick}>
        Commander
      </Button>,
    );

    const bouton = screen.getByRole("button");
    expect(bouton).toBeDisabled();
    expect(bouton).toHaveAttribute("aria-busy", "true");

    // pointerEventsCheck: 0 — MUI met `pointer-events: none` sur un bouton
    // désactivé, et userEvent refuserait alors de cliquer. On force la tentative
    // pour vérifier ce qui compte vraiment : le handler ne part pas.
    await userEvent.setup({ pointerEventsCheck: 0 }).click(bouton);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("ne laisse pas fuiter la prop block dans le DOM", () => {
    renderWithTheme(<Button block>Valider</Button>);
    expect(screen.getByRole("button")).not.toHaveAttribute("block");
  });

  it("applique réellement les styles du css prop", () => {
    // Garde-fou : le `css` prop dépend de `compiler: { emotion: true }` dans
    // next.config.ts. Sans cette option il serait silencieusement ignoré et les
    // composants s'afficheraient nus — ce test échouerait alors.
    renderWithTheme(<Button block>Valider</Button>);
    const bouton = screen.getByRole("button");

    expect(getComputedStyle(bouton).minHeight).toBe("48px");
    expect(getComputedStyle(bouton).width).toBe("100%");
    expect(getComputedStyle(bouton).textTransform).toBe("none");
  });

  it("rend les trois intentions sans planter", () => {
    const { rerender } = renderWithTheme(<Button variant="primary">A</Button>);
    expect(screen.getByRole("button", { name: "A" })).toBeInTheDocument();

    rerender(<Button variant="secondary">B</Button>);
    rerender(<Button variant="ghost">C</Button>);
    expect(screen.getByRole("button", { name: "C" })).toBeInTheDocument();
  });
});
