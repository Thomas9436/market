"use client";

import { useTheme } from "@emotion/react";
import type { TimeSerie } from "@/services/dashboard.types";
import { LineChart, couleurSerie } from "../LineChart";
import type { Serie } from "../LineChart";
import { StatusBadge } from "../StatusBadge";
import * as styles from "./ServicesCharts.styles";
import type { ServicesChartsProps } from "./ServicesCharts.types";

/**
 * Ordre FIXE des entités : la couleur d'un service ne dépend pas de ceux qui
 * sont présents sur la fenêtre (un service arrêté ne repeint pas les autres).
 */
export const ORDRE_SERVICES = [
  "gateway",
  "orders-service",
  "stock-service",
  "payment-service",
  "catalog-service",
  "auth-service",
  "dashboard-api",
] as const;

const ORDRE_FAMILLES = ["2xx", "4xx", "429", "5xx"];
const BULKHEAD = "bulkhead ";
const CIRCUIT = "circuit ouvert ";

const heure = (t: number): string =>
  new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

const enMs = (series: TimeSerie[]) =>
  series.map((s) => ({ ...s, points: s.points.map((p) => ({ t: p.t * 1000, v: p.v })) }));

/**
 * Les courbes de l'onglet Observabilité, lues dans Prometheus par le BFF.
 *
 * Quatre graphiques à un seul axe chacun — débit, latence, réponses de la
 * gateway, refus du bulkhead — plutôt qu'un graphique à deux échelles. L'état
 * des circuits n'est pas une grandeur : il est écrit en badges (ouvert ou
 * fermé maintenant, et combien de temps ouvert sur la fenêtre).
 */
export function ServicesCharts({ courbes }: ServicesChartsProps): React.JSX.Element {
  const theme = useTheme();
  const sombre = theme.palette.mode === "dark";

  const parService = (series: TimeSerie[]): Serie[] =>
    enMs(series)
      .map((s) => ({
        cle: s.label,
        libelle: s.label,
        couleur: couleurSerie(s.label, ORDRE_SERVICES, sombre),
        points: s.points,
      }))
      .sort((a, b) => indexService(a.cle) - indexService(b.cle));

  // Familles de réponses : des ÉTATS (succès, refus, saturation, panne), donc
  // les couleurs de statut du thème, toujours nommées par la légende.
  const couleurFamille: Record<string, string> = {
    "2xx": theme.palette.success.main,
    "4xx": theme.palette.text.secondary,
    "429": theme.palette.warning.main,
    "5xx": theme.palette.error.main,
  };
  const libelleFamille: Record<string, string> = {
    "2xx": "2xx succès",
    "4xx": "4xx refus (401, 403…)",
    "429": "429 limitation de débit",
    "5xx": "5xx erreur serveur",
  };
  const gateway: Serie[] = enMs(courbes.gateway)
    // Ordre écrit en dur : les clés « 429 » d'un objet seraient énumérées en premier.
    .sort((a, b) => ORDRE_FAMILLES.indexOf(a.label) - ORDRE_FAMILLES.indexOf(b.label))
    .map((s) => ({
      cle: s.label,
      libelle: libelleFamille[s.label] ?? s.label,
      couleur: couleurFamille[s.label] ?? theme.palette.text.secondary,
      points: s.points,
    }));

  const bulkhead: Serie[] = enMs(courbes.resilience.filter((s) => s.label.startsWith(BULKHEAD))).map(
    (s) => {
      const dependance = s.label.slice(BULKHEAD.length);
      return {
        cle: s.label,
        libelle: `vers ${dependance}`,
        couleur: couleurSerie(dependance, ORDRE_SERVICES, sombre),
        points: s.points,
      };
    },
  );
  const circuits = courbes.resilience
    .filter((s) => s.label.startsWith(CIRCUIT))
    .map((s) => {
      const ouverts = s.points.filter((p) => p.v === 1).length;
      const dernier = [...s.points].reverse().find((p) => p.v !== null);
      return {
        dependance: s.label.slice(CIRCUIT.length),
        ouvertMaintenant: dernier?.v === 1,
        minutesOuvert: Math.round((ouverts * courbes.stepSeconds) / 60),
      };
    });

  const debit = (v: number): string => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} req/s`;

  return (
    <div css={styles.grille}>
      <section>
        <p css={styles.titre}>Débit par service</p>
        <LineChart
          titre="Requêtes par seconde, par service"
          series={parService(courbes.throughput)}
          formatValeur={debit}
          formatInstant={heure}
        />
      </section>
      <section>
        <p css={styles.titre}>Latence p95 par service</p>
        <LineChart
          titre="Latence au 95e centile, en millisecondes"
          series={parService(courbes.latencyP95)}
          formatValeur={(v) => `${Math.round(v).toLocaleString("fr-FR")} ms`}
          formatInstant={heure}
        />
      </section>
      <section>
        <p css={styles.titre}>Réponses de la gateway</p>
        <LineChart
          titre="Réponses de la gateway Traefik par famille de code"
          series={gateway}
          formatValeur={debit}
          formatInstant={heure}
        />
      </section>
      <section>
        <p css={styles.titre}>Résilience</p>
        {circuits.length > 0 ? (
          <ul css={styles.circuits} aria-label="État des circuits breakers">
            {circuits.map((c) => (
              <li key={c.dependance}>
                <StatusBadge niveau={c.ouvertMaintenant ? "critique" : c.minutesOuvert > 0 ? "alerte" : "ok"}>
                  {`circuit ${c.dependance} : ${c.ouvertMaintenant ? "OUVERT" : "fermé"}${
                    c.minutesOuvert > 0 ? ` · ouvert ~${c.minutesOuvert} min` : ""
                  }`}
                </StatusBadge>
              </li>
            ))}
          </ul>
        ) : null}
        <LineChart
          titre="Appels refusés par le bulkhead, par minute"
          series={bulkhead}
          formatValeur={(v) => `${Math.round(v)} refus/min`}
          formatInstant={heure}
          vide="Aucun refus du bulkhead sur la fenêtre (python market.py bulkhead pour en provoquer)."
        />
      </section>
      <p css={styles.note}>
        Taux calculés sur 1 minute, un point toutes les {courbes.stepSeconds} s, sur les{" "}
        {courbes.minutes} dernières minutes. La gateway est mesurée par Traefik lui-même
        (<code>traefik_entrypoint_*</code>) : c&apos;est ce que voit le client.
      </p>
    </div>
  );
}

function indexService(cle: string): number {
  const i = (ORDRE_SERVICES as readonly string[]).indexOf(cle);
  return i < 0 ? ORDRE_SERVICES.length : i;
}
