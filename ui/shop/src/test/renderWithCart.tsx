import { ThemeProvider } from "@mui/material/styles";
import { render, type RenderOptions, type RenderResult } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { CartProvider } from "@/hooks/useCart";
import { SessionProvider } from "@/hooks/useSession";
import { theme } from "@/theme/theme";

/**
 * Pour tout ce qui touche au panier : thème + `CartProvider`.
 *
 * Le panier est relu depuis `localStorage` au premier rendu ; les tests
 * doivent donc partir d'un stockage propre, sinon un test contamine le
 * suivant.
 *
 * `SessionProvider` est là parce que l'en-tête affiche le coin « compte » :
 * sans lui, rendre le `Header` échoue. Il interroge `/api/auth/me`, que les
 * tests laissent échouer — l'état obtenu est alors celui d'un visiteur
 * anonyme, qui est exactement ce qu'on veut vérifier par défaut.
 */
export function renderWithCart(
  ui: ReactElement,
  options?: Omit<RenderOptions, "wrapper">,
): RenderResult {
  const Wrapper = ({ children }: { children: ReactNode }): React.JSX.Element => (
    <ThemeProvider theme={theme}>
      <SessionProvider>
        <CartProvider>{children}</CartProvider>
      </SessionProvider>
    </ThemeProvider>
  );
  return render(ui, { wrapper: Wrapper, ...options });
}

export * from "@testing-library/react";
