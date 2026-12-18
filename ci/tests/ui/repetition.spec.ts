import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

import { COMPTES } from "./comptes";

/**
 * Répétition automatique de la démo de 10 minutes
 * (docs/soutenance/demo-10min.md), écran par écran.
 *
 * Chaque `test` est UNE étape du script ; `python market.py demo --repetition`
 * les lance une par une, dans l'ordre, entre les commandes du terminal
 * (`trafic`, `live --coupure`, `circuit`), et chronomètre chacune. Lancées
 * seules, les étapes 3, 5 et 7 attendent un effet produit par le terminal :
 * elles échouent sans lui, c'est voulu.
 *
 * Ces étapes passent de VRAIES commandes et modifient le stock : comme la
 * démo elle-même. `python market.py reset` avant la vraie soutenance.
 */

const CAPTURES = path.join(__dirname, "captures");

function compte(role: string) {
  const trouve = COMPTES.find((c) => c.role === role);
  if (!trouve) throw new Error(`Compte de démo inconnu : ${role}`);
  return trouve;
}

async function seConnecter(page: Page, role: string, suite = "/"): Promise<void> {
  const { email, motDePasse } = compte(role);
  await page.goto(`/connexion?suite=${encodeURIComponent(suite)}`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', motDePasse);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/connexion"), { timeout: 20_000 }),
    page.getByRole("button", { name: /se connecter/i }).click(),
  ]);
}

async function capturer(page: Page, nom: string): Promise<void> {
  await page.screenshot({ path: path.join(CAPTURES, `demo-${nom}.png`), fullPage: true });
}

/** Lit la valeur (texte) d'une tuile de chiffre, d'après son libellé. */
async function tuile(page: Page, libelle: string): Promise<string> {
  // Le 2e paragraphe de la tuile est la valeur. Pas de `innerText` du bloc
  // entier : le libellé est mis en capitales par le CSS, et `innerText` rend
  // le texte TRANSFORMÉ, que l'on ne retrouverait plus pour le retirer.
  const bloc = page.getByText(libelle, { exact: true }).first().locator("..");
  return bloc.locator("p").nth(1).innerText();
}

const enNombre = (texte: string): number => Number(texte.replace(/[^\d]/g, "")) || 0;

/** Le panier en localStorage : la boutique ne garde que produit et quantité. */
async function passerCommande(page: Page): Promise<string> {
  await page.goto("/panier");
  await page.getByRole("button", { name: /^Commander/ }).click();
  await page.waitForURL(/\/commande\/ORD-/, { timeout: 30_000 });
  return page.url().split("/commande/")[1] ?? "";
}

test.describe.configure({ mode: "serial" });

test("étape 1 — un client commande deux produits", async ({ page }) => {
  // Le visiteur parcourt anonymement, remplit son panier, puis se connecte au
  // moment de payer : c'est le parcours montré au jury.
  await page.goto("/");
  for (const rang of [0, 1]) {
    await page.goto("/");
    await page.locator('a[href^="/produit/"]').nth(rang).click();
    await page.waitForURL(/\/produit\//);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
  }
  await page.goto("/panier");
  await page.getByRole("link", { name: "Se connecter pour commander" }).click();
  await page.waitForURL(/\/connexion/);
  const { email, motDePasse } = compte("admin");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', motDePasse);
  await Promise.all([
    // Sur le chemin, pas l'URL entière : `/connexion?suite=/panier` contient aussi « /panier ».
    page.waitForURL((url) => url.pathname === "/panier", { timeout: 20_000 }),
    page.getByRole("button", { name: /se connecter/i }).click(),
  ]);
  const reference = await passerCommande(page);
  expect(reference).toMatch(/^ORD-\d{8}$/);
  await expect(page.getByText("Payée").first()).toBeVisible({ timeout: 20_000 });
  await capturer(page, "1-commande");
});

test("étape 2 — au-dessus de 200 €, le paiement est refusé", async ({ page, request }) => {
  const reponse = await request.get("/api/products?limit=100");
  const { items } = (await reponse.json()) as { items: { productId: number; priceCents: number }[] };
  const cher = items.filter((p) => p.priceCents >= 10_001).sort((a, b) => a.priceCents - b.priceCents)[0];
  expect(cher, "un produit à plus de 100 € dans les 100 premiers").toBeDefined();
  const quantite = Math.floor(20_000 / cher!.priceCents) + 1;

  await seConnecter(page, "admin");
  await page.goto(`/produit/${cher!.productId}`);
  for (let i = 1; i < quantite; i += 1) {
    await page.getByRole("button", { name: "Augmenter la quantité" }).click();
  }
  await page.getByRole("button", { name: "Ajouter au panier" }).click();
  await passerCommande(page);
  await expect(page.getByText("Paiement refusé").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/stock réservé a été rendu/).first()).toBeVisible();
  await capturer(page, "2-refus");
});

test("étape 3 — les chiffres du jour montent seuls", async ({ page }) => {
  // `python market.py trafic` tourne pendant cette étape (lancé par la
  // répétition) : le compteur doit bouger SANS recharger la page.
  test.setTimeout(150_000);
  await seConnecter(page, "admin", "/dashboard");
  await page.goto("/dashboard");
  await expect(page.getByText("Commandes payées", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  const avant = enNombre(await tuile(page, "Commandes payées"));
  await expect
    .poll(async () => enNombre(await tuile(page, "Commandes payées")), {
      timeout: 120_000,
      intervals: [5_000],
    })
    .toBeGreaterThan(avant);
  await page.getByText("Ventes des 30 derniers jours").scrollIntoViewIfNeeded();
  await expect(page.getByText("Produits les plus vendus")).toBeVisible();
  await capturer(page, "3-vue-ensemble");
});

test("étape 4 — réassort depuis une alerte", async ({ page }) => {
  await seConnecter(page, "admin", "/dashboard");
  await page.goto("/dashboard");
  const lien = page.getByRole("link", { name: /Ajuster le stock du produit/ }).first();
  await expect(lien).toBeVisible({ timeout: 30_000 });
  await lien.click();
  await page.waitForURL(/\/dashboard\/logistique\?produit=\d+/);
  const plus = page.getByRole("button", { name: "+50" }).first();
  await expect(plus).toBeVisible({ timeout: 20_000 });
  await plus.click();
  await expect(page.getByRole("status").filter({ hasText: /Kafka/ })).toBeVisible({ timeout: 20_000 });
  await capturer(page, "4-reassort");
});

test("étape 5 — le circuit s'ouvre sous les yeux du jury", async ({ page }) => {
  // `python market.py circuit` arrête le paiement pendant cette étape.
  test.setTimeout(180_000);
  await seConnecter(page, "admin", "/dashboard/observabilite");
  await page.goto("/dashboard/observabilite");
  await expect(page.getByText("Les dernières minutes")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/circuit payment-service : OUVERT/)).toBeVisible({ timeout: 150_000 });
  await capturer(page, "5-circuit-ouvert");
});

test("étape 6 — un analyste est refusé par les services", async ({ page }) => {
  await seConnecter(page, "analyst", "/dashboard/logistique?produit=6");
  await page.goto("/dashboard/logistique?produit=6");
  const plus = page.getByRole("button", { name: "+50" }).first();
  await expect(plus).toBeVisible({ timeout: 20_000 });
  await plus.click();
  await expect(page.getByRole("alert").filter({ hasText: "Refusé par l'API Stock (403)" })).toBeVisible();

  const refus = page.waitForResponse((r) => r.url().includes("/api/dashboard/services"));
  await page.goto("/dashboard/observabilite");
  expect((await refus).status()).toBe(403);
  await expect(page.getByText(/HTTP 403/i).first()).toBeVisible();
  await capturer(page, "6-analyste-403");
});

test("étape 7 — la commande passée pendant la coupure finit comptée", async ({ page }) => {
  // Lancée EN MÊME TEMPS que `live --coupure` et laissée ouverte, comme la 3e
  // fenêtre de la démo : on clique la référence affichée par le terminal, puis
  // les étapes du parcours doivent se cocher SANS recharger la page.
  test.setTimeout(720_000);
  const journal = process.env.JOURNAL_COUPURE;
  if (!journal) throw new Error("JOURNAL_COUPURE : lancer `python market.py demo --repetition`");
  await seConnecter(page, "admin", "/dashboard");
  let reference = "";
  await expect
    .poll(() => (reference = /ORD-\d{8}/.exec(readFileSync(journal, "utf-8"))?.[0] ?? ""), {
      timeout: 60_000,
    })
    .not.toBe("");
  await page.goto("/dashboard/commandes");
  await page.getByRole("button", { name: reference }).click({ timeout: 20_000 });
  const etapes = page.getByRole("list", { name: "Parcours de la commande" }).getByRole("listitem");
  await expect(etapes.nth(3)).toContainText("en attente", { timeout: 30_000 });
  await capturer(page, "7a-coupure-en-attente");
  await expect(etapes.nth(3)).toContainText("chiffres du jour (payée)comptée", { timeout: 600_000 });
  await expect(etapes.nth(2)).toContainText("doublons gardés en raw 0");
  await capturer(page, "7b-reprise-comptee");
});
