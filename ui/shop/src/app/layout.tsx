import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Footer } from "@/features/layout/Footer";
import { Header } from "@/features/layout/Header";
import { fontBody, fontDisplay } from "@/theme/fonts";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "Market — boutique", template: "%s · Market" },
  description:
    "Catalogue et commandes en ligne de Market. Prix et disponibilités issus des bases de la plateforme.",
};

export default function RootLayout({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    // Les classes des polices posent --font-display et --font-body, lues par le
    // thème MUI. `suppressHydrationWarning` : l'attribut de thème clair/sombre
    // est écrit par InitColorSchemeScript avant l'hydratation.
    <html
      lang="fr"
      suppressHydrationWarning
      className={`${fontDisplay.variable} ${fontBody.variable}`}
    >
      <body>
        <Providers>
          <Header />
          {children}
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
