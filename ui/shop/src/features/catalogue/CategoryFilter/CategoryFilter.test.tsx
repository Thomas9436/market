import userEvent from "@testing-library/user-event";
import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { CategoryFilter } from "./CategoryFilter";

const rubriques = [
  { category: "Audio", total: 64 },
  { category: "Maison", total: 31 },
];

describe("CategoryFilter", () => {
  it("ne s'affiche pas sans rubrique (dégradation propre)", () => {
    const { container } = renderWithTheme(<CategoryFilter categories={[]} onChange={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("annonce son rôle de filtre", () => {
    renderWithTheme(<CategoryFilter categories={rubriques} onChange={jest.fn()} />);
    expect(screen.getByRole("group", { name: "Filtrer par rubrique" })).toBeInTheDocument();
  });

  it("marque « Tout » actif quand aucune rubrique n'est choisie", () => {
    renderWithTheme(<CategoryFilter categories={rubriques} onChange={jest.fn()} />);
    expect(screen.getByRole("button", { name: "Tout" })).toHaveAttribute("aria-pressed", "true");
  });

  it("choisit une rubrique et affiche son compteur", async () => {
    const onChange = jest.fn();
    renderWithTheme(<CategoryFilter categories={rubriques} onChange={onChange} />);

    expect(screen.getByText("64")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Audio/ }));
    expect(onChange).toHaveBeenCalledWith("Audio");
  });

  it("retire le filtre si on reclique la rubrique active", async () => {
    const onChange = jest.fn();
    renderWithTheme(
      <CategoryFilter categories={rubriques} value="Audio" onChange={onChange} />,
    );

    await userEvent.click(screen.getByRole("button", { name: /Audio/ }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });
});
