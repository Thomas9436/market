import { ThemeProvider } from "@mui/material/styles";
import { render, type RenderOptions, type RenderResult } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { theme } from "@/theme/theme";

/**
 * Les composants du design system lisent le thème (jetons `market`, palette).
 * Les rendre sans ThemeProvider lèverait une erreur : tous les tests RTL
 * passent donc par ici.
 */
export function renderWithTheme(
  ui: ReactElement,
  options?: Omit<RenderOptions, "wrapper">,
): RenderResult {
  const Wrapper = ({ children }: { children: ReactNode }): React.JSX.Element => (
    <ThemeProvider theme={theme}>{children}</ThemeProvider>
  );
  return render(ui, { wrapper: Wrapper, ...options });
}

export * from "@testing-library/react";
