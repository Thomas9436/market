import fs from "node:fs";
import path from "node:path";
import { expect, test, type ConsoleMessage, type Page, type Request } from "@playwright/test";

import { COMPTES, PAGES_DASHBOARD } from "./comptes";

const CAPTURES = path.join(__dirname, "captures");
fs.mkdirSync(CAPTURES, { recursive: true });

/** Ce qu'un humain ne voit pas mais qui gâche une démo : une erreur dans la
 *  console, une requête en échec. On les collecte page par page. */
type Incidents = { console: string[]; requetes: string[] };

function surveiller(page: Page): Incidents {
  const incidents: Incidents = { console: [], requetes: [] };
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() === "error") incidents.console.push(message.text());
  });
  page.on("requestfailed", (requete: Request) => {
    // Next préchauffe les pages survolées (`?_rsc=`) et ANNULE ces requêtes
    // dès qu'on navigue : c'est le fonctionnement normal du routeur, pas un
    // incident. Les compter ferait échouer chaque parcours pour rien.
    const prechargement =
      requete.url().includes("_rsc=") && requete.failure()?.errorText === "net::ERR_ABORTED";
    if (prechargement) return;
    incidents.requetes.push(`${requete.method()} ${requete.url()} — ${requete.failure()?.errorText}`);
  });
  page.on("response", (reponse) => {
    if (reponse.status() >= 400) {
      incidents.requetes.push(`${reponse.status()} ${reponse.request().method()} ${reponse.url()}`);
    }
  });
  return incidents;
}

function journaliser(nom: string, incidents: Incidents): void {
  fs.writeFileSync(
    path.join(CAPTURES, `${nom}.incidents.json`),
    JSON.stringify(incidents, null, 2),
    "utf8",
  );
}

async function capturer(page: Page, nom: string): Promise<void> {
  // On attend que l'écran se stabilise : capturer les squelettes de
  // chargement ne dit rien de ce que le jury verra.
  await page.waitForLoadState("networkidle");
  // Pleine page : un panneau qui déborde sous la ligne de flottaison est
  // justement ce qu'on cherche à voir.
  await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
}

async function seConnecter(page: Page, email: string, motDePasse: string): Promise<void> {
  await page.goto("/connexion");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', motDePasse);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/connexion"), { timeout: 20_000 }),
    page.getByRole("button", { name: /se connecter/i }).click(),
  ]);
}

test.describe("@captures vitrine publique", () => {
  test("un visiteur anonyme voit le catalogue, une fiche et son panier", async ({ page }) => {
    const incidents = surveiller(page);

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await capturer(page, "00-vitrine");

    // Première fiche produit atteinte comme un visiteur : en cliquant.
    const premier = page.locator('a[href^="/produit/"]').first();
    await expect(premier).toBeVisible();
    await premier.click();
    await page.waitForURL(/\/produit\//);
    await capturer(page, "01-fiche-produit");

    await page.goto("/panier");
    await capturer(page, "02-panier-vide");

    await page.goto("/connexion");
    await capturer(page, "03-connexion");

    journaliser("vitrine", incidents);
    expect(incidents.requetes, "requêtes en échec sur la vitrine").toEqual([]);
    expect(incidents.console, "erreurs console sur la vitrine").toEqual([]);
  });
});

for (const compte of COMPTES) {
  test.describe(`@captures rôle ${compte.role}`, () => {
    test(`voit ses onglets et aucune page ne casse`, async ({ page }) => {
      const incidents = surveiller(page);

      await seConnecter(page, compte.email, compte.motDePasse);
      await capturer(page, `10-${compte.role}-apres-connexion`);

      // L'espace compte : profil, rôles, onglets ouverts et commandes du
      // compte. Il est servi à TOUT compte connecté, quel que soit le rôle.
      await page.goto("/compte");
      await page.waitForLoadState("networkidle");
      await expect(
        page.getByRole("heading", { name: /votre compte/i }),
        `${compte.role} doit avoir son espace compte`,
      ).toBeVisible();
      await capturer(page, `0${9}-${compte.role}-compte`);

      for (const [index, vue] of PAGES_DASHBOARD.entries()) {
        const autorise = compte.onglets.includes(
          { "vue-ensemble": "overview", commandes: "orders", catalogue: "catalog",
            logistique: "logistics", observabilite: "observability" }[vue.nom] as string,
        );
        await page.goto(vue.chemin);
        // Le temps que le panneau ait fini de charger : on capture l'écran
        // tel qu'il se stabilise, pas ses squelettes.
        await page.waitForLoadState("networkidle");
        await capturer(page, `1${index + 1}-${compte.role}-${vue.nom}${autorise ? "" : "-interdit"}`);

        if (autorise) {
          // Un onglet autorisé doit montrer des DONNÉES. On ne demande pas
          // zéro 403 : la Vue d'ensemble d'un `catalog_manager` contient le
          // panneau « suivi des flux », que la matrice RBAC lui refuse — le
          // panneau affiche alors son refus, et c'est voulu.
          // `table:visible` et non `table` : le tableau heure par heure de la
          // Vue d'ensemble vit dans un volet replié, il est donc présent dans
          // le DOM mais masqué tant qu'on ne l'ouvre pas.
          await expect(
            page.locator("table:visible").first(),
            `${compte.role} doit voir des données sur ${vue.nom}`,
          ).toBeVisible();
        } else {
          // Onglet interdit atteint par son URL : la page s'affiche, et ce
          // sont les DONNÉES qui sont refusées par le serveur. C'est la
          // démonstration attendue, pas un incident.
          await expect(page.getByText(/HTTP 403/i).first()).toBeVisible();
        }
      }

      journaliser(compte.role, incidents);
      // Les 403 des onglets interdits sont attendus ; tout le reste est un défaut.
      const inattendues = incidents.requetes.filter((ligne) => !ligne.startsWith("403 "));
      expect(inattendues, `requêtes en échec (${compte.role})`).toEqual([]);
      // Un refus 403 écrit forcément une ligne dans la console du navigateur :
      // c'est le refus voulu, pas un défaut de l'écran.
      const bruit = incidents.console.filter((ligne) => !ligne.includes("403"));
      expect(bruit, `erreurs console (${compte.role})`).toEqual([]);
    });
  });
}

/**
 * Les deux panneaux qui montrent le Lakehouse : la Logistique liste les jeux
 * catalogués et l'historique Delta lu dans `_delta_log` ; un clic sur une
 * référence de l'onglet Commandes la suit de la saga jusqu'aux registres du
 * flux. Lecture seule.
 */
test.describe("@captures le Lakehouse dans l'application", () => {
  test("admin voit les zones, les versions Delta et le parcours d'une commande", async ({ page }) => {
    const incidents = surveiller(page);
    const admin = COMPTES.find((compte) => compte.role === "admin");
    if (!admin) throw new Error("compte admin absent de comptes.ts");
    await seConnecter(page, admin.email, admin.motDePasse);
    // Quitter une page avant qu'elle ait fini de charger annule ses requêtes
    // (`net::ERR_ABORTED`) : ce serait compté comme un défaut.
    await page.waitForLoadState("networkidle");

    await page.goto("/dashboard/logistique");
    await expect(page.getByText("Le Lakehouse derrière cet onglet")).toBeVisible();
    await expect(page.getByRole("list", { name: /^Versions de / })).toBeVisible({ timeout: 30_000 });
    await page.getByText("Le Lakehouse derrière cet onglet").scrollIntoViewIfNeeded();
    await capturer(page, "30-admin-lakehouse");
    await page.waitForLoadState("networkidle");

    await page.goto("/dashboard/commandes");
    await page.getByRole("table").getByRole("button").first().click();
    const parcours = page.getByRole("list", { name: "Parcours de la commande" });
    await expect(parcours.getByRole("listitem")).toHaveCount(4, { timeout: 30_000 });
    await expect(parcours.getByText(/Saga · PostgreSQL/)).toBeVisible();
    await parcours.scrollIntoViewIfNeeded();
    await capturer(page, "31-admin-parcours-commande");

    journaliser("admin-lakehouse", incidents);
    expect(incidents.requetes, "requêtes en échec").toEqual([]);
    expect(incidents.console, "erreurs console").toEqual([]);
  });
});

/**
 * L'écriture depuis le dashboard : un réassort de +50 sur la première ligne
 * du produit 6, enregistré par l'API Stock (verrou optimiste `If-Match`).
 * `logistics` réussit ; `analyst` voit le même formulaire et reçoit le 403
 * du SERVICE — l'interface ne grise rien, c'est le serveur qui refuse.
 * Ce test MODIFIE le stock de la base de démo, comme `python market.py trafic`.
 */
test.describe("@captures ajustement du stock", () => {
  for (const role of ["logistics", "analyst"] as const) {
    test(`${role} ajuste le stock du produit 6`, async ({ page }) => {
      const compte = COMPTES.find((c) => c.role === role)!;
      await seConnecter(page, compte.email, compte.motDePasse);
      await page.goto("/dashboard/logistique?produit=6");
      const saisie = page.getByRole("spinbutton", { name: /Nouvelle quantité, entrepôt/ }).first();
      await expect(saisie).toBeVisible({ timeout: 20_000 });
      const avant = Number(await saisie.getAttribute("placeholder"));

      const reponse = page.waitForResponse(
        (r) => r.url().includes("/api/dashboard/stock/6") && r.request().method() === "PUT",
      );
      await page.getByRole("button", { name: "+50" }).first().click();
      const statut = (await reponse).status();

      if (role === "logistics") {
        expect(statut).toBe(200);
        await expect(page.getByRole("status").filter({ hasText: /Kafka/ })).toBeVisible();
        await expect(saisie).toHaveAttribute("placeholder", String(avant + 50));
      } else {
        expect(statut).toBe(403);
        // Le routeur de Next pose aussi un `role="alert"` (vide) : on vise le message.
        await expect(page.getByRole("alert").filter({ hasText: "Refusé par l'API Stock (403)" })).toBeVisible();
        await expect(saisie).toHaveAttribute("placeholder", String(avant));
      }
      // Pas de `networkidle` ici : l'onglet relit ses alertes toutes les 15 s,
      // le réseau n'est jamais au repos assez longtemps. Le message est affiché.
      await page.screenshot({ path: path.join(CAPTURES, `20-${role}-ajustement-stock.png`), fullPage: true });
    });
  }
});
