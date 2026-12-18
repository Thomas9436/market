import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { Skeleton } from "./Skeleton";

describe("Skeleton", () => {
  it("est masqué aux lecteurs d'écran (la liste annonce déjà le chargement)", () => {
    renderWithTheme(<Skeleton />);
    expect(screen.getByTestId("skeleton")).toHaveAttribute("aria-hidden", "true");
  });

  it("applique la largeur demandée", () => {
    renderWithTheme(<Skeleton width="12ch" />);
    expect(getComputedStyle(screen.getByTestId("skeleton")).width).toBe("12ch");
  });

  it("prend une forme carrée en variante block", () => {
    renderWithTheme(<Skeleton variant="block" />);
    // jsdom normalise « 1 / 1 » en « 1/1 ».
    expect(getComputedStyle(screen.getByTestId("skeleton")).aspectRatio).toBe("1/1");
  });
});
