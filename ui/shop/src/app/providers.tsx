"use client";

import CssBaseline from "@mui/material/CssBaseline";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { ThemeProvider } from "@mui/material/styles";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import type { ReactNode } from "react";
import { CartProvider } from "@/hooks/useCart";
import { SessionProvider } from "@/hooks/useSession";
import { GlobalStyles } from "@/theme/GlobalStyles";
import { theme } from "@/theme/theme";

/**
 * Emotion a besoin de son cache côté serveur pour que le CSS arrive AVEC le
 * HTML (pas de flash sans style). AppRouterCacheProvider s'en charge pour le
 * App Router.
 *
 * `InitColorSchemeScript` applique le thème clair/sombre AVANT la peinture :
 * sans lui, un visiteur en mode sombre verrait un éclair blanc au chargement.
 *
 * `CartProvider` enveloppe TOUTE l'application, en-tête compris : un ajout
 * fait depuis une fiche produit doit se voir immédiatement dans la pastille
 * du panier, sans rechargement.
 *
 * `SessionProvider` l'enveloppe aussi, pour la même raison : l'en-tête doit
 * afficher « Connexion » ou le nom de la personne connectée sans que chaque
 * page ait à redemander qui elle est.
 */
export function Providers({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <AppRouterCacheProvider options={{ key: "mk" }}>
      {/* Thème CLAIR imposé : les styles maison lisent la palette claire, alors
          qu'en mode « system » les composants MUI basculaient en sombre sur un
          poste réglé en sombre — boutons vert pâle sur fond crème. */}
      <ThemeProvider theme={theme} defaultMode="light">
        <InitColorSchemeScript attribute="data-mui-color-scheme" defaultMode="light" />
        <CssBaseline />
        <GlobalStyles />
        <SessionProvider>
          <CartProvider>{children}</CartProvider>
        </SessionProvider>
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
