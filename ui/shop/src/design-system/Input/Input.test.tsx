import userEvent from "@testing-library/user-event";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { Input } from "./Input";

describe("Input", () => {
  it("associe le libellé au champ (accessibilité)", () => {
    renderWithTheme(<Input label="Rechercher un produit" />);
    expect(screen.getByLabelText("Rechercher un produit")).toBeInTheDocument();
  });

  it("remonte la saisie de l'utilisateur", async () => {
    const onChange = jest.fn();
    renderWithTheme(<Input label="Ville" onChange={onChange} />);

    await userEvent.type(screen.getByLabelText("Ville"), "Lyon");

    expect(onChange).toHaveBeenCalled();
    expect(screen.getByLabelText("Ville")).toHaveValue("Lyon");
  });

  it("affiche l'aide, puis l'erreur qui la remplace", () => {
    const { rerender } = renderWithTheme(<Input label="Code postal" hint="5 chiffres" />);
    expect(screen.getByText("5 chiffres")).toBeInTheDocument();

    rerender(<Input label="Code postal" hint="5 chiffres" errorMessage="Code postal invalide" />);

    expect(screen.queryByText("5 chiffres")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Code postal invalide");
    expect(screen.getByLabelText("Code postal")).toBeInvalid();
  });

  it("donne deux identifiants différents à deux instances", () => {
    renderWithTheme(
      <>
        <Input label="Premier" />
        <Input label="Second" />
      </>,
    );
    const premier = screen.getByLabelText("Premier");
    const second = screen.getByLabelText("Second");
    expect(premier.id).not.toBe(second.id);
  });
});
