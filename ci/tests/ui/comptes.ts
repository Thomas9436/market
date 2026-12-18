import fs from "node:fs";
import path from "node:path";

/** Les mots de passe ne sont JAMAIS dans le code : ils viennent de `.env`,
 *  lui-même généré depuis `secrets/SECRETS.md` (`python market.py env`). */
const RACINE = path.resolve(__dirname, "../../..");

function env(): Record<string, string> {
  const brut = fs.readFileSync(path.join(RACINE, ".env"), "utf8");
  const valeurs: Record<string, string> = {};
  for (const ligne of brut.split("\n")) {
    if (!ligne || ligne.startsWith("#") || !ligne.includes("=")) continue;
    const [cle, ...reste] = ligne.split("=");
    valeurs[cle.trim()] = reste.join("=").trim();
  }
  return valeurs;
}

export const ENV = env();

export type Compte = {
  role: string;
  email: string;
  motDePasse: string;
  /** Onglets attendus, servis par `allowedTabs` de `GET /v1/me`. */
  onglets: string[];
};

export const COMPTES: Compte[] = [
  { role: "admin", email: "admin@market.test", motDePasse: ENV.DEMO_ADMIN_PASSWORD,
    onglets: ["overview", "orders", "catalog", "logistics", "observability"] },
  { role: "catalog_manager", email: "catalog@market.test", motDePasse: ENV.DEMO_CATALOG_PASSWORD,
    onglets: ["overview", "catalog"] },
  { role: "analyst", email: "analyst@market.test", motDePasse: ENV.DEMO_ANALYST_PASSWORD,
    onglets: ["overview", "orders", "catalog", "logistics"] },
  { role: "logistics", email: "logistics@market.test", motDePasse: ENV.DEMO_LOGISTICS_PASSWORD,
    onglets: ["overview", "orders", "catalog", "logistics"] },
];

export const PAGES_DASHBOARD = [
  { chemin: "/dashboard", nom: "vue-ensemble" },
  { chemin: "/dashboard/commandes", nom: "commandes" },
  { chemin: "/dashboard/catalogue", nom: "catalogue" },
  { chemin: "/dashboard/logistique", nom: "logistique" },
  { chemin: "/dashboard/observabilite", nom: "observabilite" },
];
