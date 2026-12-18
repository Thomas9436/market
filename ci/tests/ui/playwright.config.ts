import { defineConfig } from "@playwright/test";

/**
 * Parcours visuels de l'interface unique (`ui/shop`).
 *
 * Deux choix à connaître :
 * - `channel: "chrome"` réutilise le Chrome déjà installé sur la machine : rien
 *   à télécharger, et on teste le navigateur que le jury aura devant lui.
 * - aucun `webServer` : la plateforme se démarre avec `python market.py up`,
 *   comme pour les tests de bout en bout. Un test qui démarre lui-même la
 *   plateforme testerait autre chose que ce qu'on démontre.
 */
export default defineConfig({
  testDir: ".",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Un seul navigateur à la fois : les captures doivent être comparables, et
  // la boutique partage son compte technique entre les onglets.
  workers: 1,
  reporter: [["list"]],
  outputDir: "resultats",
  use: {
    baseURL: process.env.SHOP_URL ?? "http://localhost:3000",
    channel: "chrome",
    headless: true,
    viewport: { width: 1440, height: 900 },
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    screenshot: "only-on-failure",
    video: "off",
  },
});
