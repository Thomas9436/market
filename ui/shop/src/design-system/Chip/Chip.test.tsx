import userEvent from "@testing-library/user-event";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { Chip } from "./Chip";

describe("Chip", () => {
  it("expose son état d'interrupteur", () => {
    const { rerender } = renderWithTheme(<Chip>Audio</Chip>);
    expect(screen.getByRole("button", { name: /Audio/ })).toHaveAttribute("aria-pressed", "false");

    rerender(<Chip selected>Audio</Chip>);
    expect(screen.getByRole("button", { name: /Audio/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("remonte le clic", async () => {
    const onClick = jest.fn();
    renderWithTheme(<Chip onClick={onClick}>Audio</Chip>);

    await userEvent.click(screen.getByRole("button", { name: /Audio/ }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("affiche le compteur quand il est fourni", () => {
    renderWithTheme(<Chip count={42}>Audio</Chip>);
    expect(screen.getByText("42")).toBeInTheDocument();
  });

  it("n'affiche aucun compteur sinon", () => {
    renderWithTheme(<Chip>Audio</Chip>);
    expect(screen.getByRole("button")).toHaveTextContent(/^Audio$/);
  });
});
