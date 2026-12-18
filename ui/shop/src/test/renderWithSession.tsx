import { ThemeProvider } from "@mui/material/styles";
import { render, type RenderOptions, type RenderResult } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { SessionProvider } from "@/hooks/useSession";
import type { Me } from "@/services/auth.types";
import { theme } from "@/theme/theme";

/**
 * Pour tout ce qui dépend de « qui est connecté » : thème + `SessionProvider`.
 *
 * Le provider interroge `GET /api/auth/me` au montage. Un test ne peut donc pas
 * lui *passer* un profil : il doit répondre à cet appel, comme le serveur le
 * ferait. C'est volontairement contraignant — c'est la même contrainte que dans
 * l'application, où la page n'a aucun moyen de se déclarer connectée
 * elle-même (ADR-011).
 */
export function renderWithSession(
  ui: ReactElement,
  options?: Omit<RenderOptions, "wrapper">,
): RenderResult {
  const Wrapper = ({ children }: { children: ReactNode }): React.JSX.Element => (
    <ThemeProvider theme={theme}>
      <SessionProvider>{children}</SessionProvider>
    </ThemeProvider>
  );
  return render(ui, { wrapper: Wrapper, ...options });
}

/** Un profil de test, aux formes du contrat (`GET /v1/me`). */
export function unProfil(surcharge: Partial<Me> = {}): Me {
  return {
    sub: "11111111-1111-4111-8111-111111111111",
    email: "analyst@market.test",
    fullName: "Alice Analyste",
    roles: ["analyst"],
    allowedTabs: ["overview", "orders", "catalog", "logistics"],
    ...surcharge,
  };
}

/**
 * Installe un `fetch` de test qui répond aux routes du BFF.
 *
 * Les clés sont des fragments d'URL, les valeurs la réponse à rendre. Toute
 * URL non déclarée reçoit un 404 : un appel réseau oublié se voit, au lieu de
 * faire échouer le test ailleurs avec un message incompréhensible.
 */
export function installerFetch(
  routes: Record<string, { status: number; corps?: unknown }>,
): jest.Mock {
  const faux = jest.fn(async (entree: RequestInfo | URL) => {
    const url = typeof entree === "string" ? entree : entree.toString();
    const cle = Object.keys(routes).find((fragment) => url.includes(fragment));
    const reponse = (cle ? routes[cle] : undefined) ?? {
      status: 404,
      corps: { message: `Route non simulée : ${url}` },
    };
    return {
      ok: reponse.status >= 200 && reponse.status < 300,
      status: reponse.status,
      json: async () => reponse.corps,
    } as Response;
  });
  global.fetch = faux as unknown as typeof fetch;
  return faux;
}

export * from "@testing-library/react";
