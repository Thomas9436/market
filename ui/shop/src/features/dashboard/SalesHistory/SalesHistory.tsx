"use client";

import { useTheme } from "@emotion/react";
import { formatPriceCents } from "@/utils/price";
import { formatNombre } from "@/utils/dashboard";
import { LineChart } from "../LineChart";
import { RankedBars } from "../RankedBars";
import { StatTile } from "../StatTile";
import * as styles from "./SalesHistory.styles";
import type { SalesHistoryProps } from "./SalesHistory.types";

const CANAUX: Record<string, string> = {
  WEB: "Site web",
  MOBILE_APP: "Application mobile",
  MARKETPLACE: "Place de marché",
};

/** Évolution par rapport aux 30 jours précédents, écrite en clair (signe compris). */
export function evolution(actuel: number, precedent: number): string | undefined {
  if (precedent <= 0) return undefined;
  const pct = ((actuel - precedent) / precedent) * 100;
  const signe = pct > 0 ? "+" : pct < 0 ? "−" : "±";
  return `${signe}${Math.abs(pct).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % vs 30 j précédents`;
}

const jourCourt = (t: number): string =>
  new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", timeZone: "UTC" });

/**
 * Historique des ventes des 30 derniers jours : ce que le flux ne peut pas
 * montrer, puisque les commandes du jeu de données n'ont jamais traversé Kafka.
 *
 * Quatre tuiles avec leur évolution, la courbe du chiffre d'affaires par jour,
 * puis trois classements (produits, entrepôts, canaux). Un seul axe par
 * graphique : le nombre de commandes et le chiffre d'affaires n'ont pas la même
 * échelle, ils ne partagent donc pas une courbe — les commandes sont dans les
 * tuiles et dans le tableau.
 */
export function SalesHistory({ historique, nomsProduits }: SalesHistoryProps): React.JSX.Element {
  const theme = useTheme();
  const { totals: periode, previous: avant } = historique;
  const caTotal = periode.revenueCents || 1;

  return (
    <>
      <div css={styles.tuiles}>
        <StatTile
          libelle="Chiffre d'affaires"
          valeur={formatPriceCents(periode.revenueCents)}
          detail={evolution(periode.revenueCents, avant.revenueCents)}
        />
        <StatTile
          libelle="Commandes payées"
          valeur={formatNombre(periode.orders)}
          detail={evolution(periode.orders, avant.orders)}
        />
        <StatTile
          libelle="Panier moyen"
          valeur={periode.averageBasketCents == null ? "—" : formatPriceCents(periode.averageBasketCents)}
          detail={
            periode.averageBasketCents != null && avant.averageBasketCents != null
              ? evolution(periode.averageBasketCents, avant.averageBasketCents)
              : undefined
          }
        />
        <StatTile
          libelle="Articles vendus"
          valeur={formatNombre(periode.unitsSold)}
          detail={evolution(periode.unitsSold, avant.unitsSold)}
        />
      </div>

      <p css={styles.sousTitre}>Chiffre d&apos;affaires par jour</p>
      <LineChart
        titre="Chiffre d'affaires par jour sur 30 jours"
        aire
        series={[
          {
            cle: "ca",
            libelle: "Chiffre d'affaires",
            couleur: theme.palette.primary.main,
            // Minuit UTC du jour : le libellé est formaté en UTC, donc le jour
            // affiché est exactement celui que l'API envoie.
            points: historique.days.map((d) => ({ t: Date.parse(`${d.day}T00:00:00Z`), v: d.revenueCents })),
          },
        ]}
        // Des milliers d'euros par jour : l'axe parle en k€, l'infobulle et le
        // tableau aussi, pour qu'une même valeur ne s'écrive pas de deux façons.
        formatValeur={(v) =>
          `${(v / 100_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k€`
        }
        formatInstant={jourCourt}
      />

      <div css={styles.classements}>
        <section>
          <p css={styles.sousTitre}>Produits les plus vendus</p>
          <RankedBars
            titre="Produits classés par chiffre d'affaires"
            lignes={historique.topProducts.map((p) => ({
              cle: String(p.productId),
              libelle: nomsProduits[p.productId]?.name ?? `Produit ${p.productId}`,
              valeur: p.revenueCents,
              etiquette: formatPriceCents(p.revenueCents),
              detail: `${formatNombre(p.unitsSold)} u.`,
            }))}
          />
        </section>
        <section>
          <p css={styles.sousTitre}>Par entrepôt d&apos;expédition</p>
          <RankedBars
            titre="Chiffre d'affaires par entrepôt"
            lignes={historique.warehouses.map((w) => ({
              cle: String(w.warehouseId ?? "aucun"),
              libelle: w.code,
              valeur: w.revenueCents,
              etiquette: formatPriceCents(w.revenueCents),
              detail: `${Math.round((w.revenueCents / caTotal) * 100)} %`,
            }))}
          />
        </section>
        <section>
          <p css={styles.sousTitre}>Par canal de vente</p>
          <RankedBars
            titre="Chiffre d'affaires par canal"
            lignes={historique.channels.map((c) => ({
              cle: c.channel,
              libelle: CANAUX[c.channel] ?? c.channel,
              valeur: c.revenueCents,
              etiquette: formatPriceCents(c.revenueCents),
              detail: `${formatNombre(c.orders)} cmd · ${Math.round((c.revenueCents / caTotal) * 100)} %`,
            }))}
          />
        </section>
      </div>

      <p css={styles.note}>
        Du {periode.fromDay} au {periode.toDay} ({historique.timezone}), comparé au {avant.fromDay} →{" "}
        {avant.toDay}. Une vente est une commande <strong>payée</strong>, datée du paiement — la même
        définition que les chiffres du jour.
      </p>
    </>
  );
}
