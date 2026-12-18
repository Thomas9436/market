"use client";

import { useState } from "react";
import {
  DataTable,
  EtatRessource,
  Panel,
  ServicesCharts,
  StatTile,
  StatusBadge,
} from "@/features/dashboard";
import type { Niveau } from "@/features/dashboard";
import { useRessource } from "@/hooks/useRessource";
import type { ServiceHealth, ServicesTimeseries, StreamHealth } from "@/services/dashboard.types";
import { formatDateHeure, formatNombre, formatPourcent } from "@/utils/dashboard";
import { GRAFANA as GRAFANA_RACINE } from "@/utils/grafana";
import * as styles from "./page.styles";

const NIVEAUX: Record<ServiceHealth["status"], Niveau> = {
  OK: "ok",
  DEGRADE: "alerte",
  KO: "critique",
};

/**
 * Onglet 5 — Observabilité.
 *
 * Seul onglet dont les chiffres ne viennent pas du Lakehouse : la santé d'un
 * service est une mesure de l'instant. Le BFF interroge **Prometheus**, qui
 * scrute les `/metrics` des six services et de la gateway — rien n'est recopié
 * à la main, et un service arrêté passe en `KO` tout seul.
 *
 * Réservé à `admin` : c'est le seul rôle à qui le projet montre cet onglet
 * (ADR-011). Un `analyst` qui forcerait l'URL verrait l'écran et recevrait un
 * **403** sur les données — ce qui est exactement la démonstration attendue.
 *
 * Les courbes des dernières minutes sont tracées ici, depuis la même source
 * (Prometheus, via le BFF) : pendant une démonstration, on voit la rafale de
 * `python market.py trafic` ou le circuit ouvert sans quitter l'application.
 * Grafana n'est PAS intégré en iframe : la page appellerait alors un service
 * sans passer par la gateway. L'historique long et les traces y restent, à un
 * clic.
 */

/** Fenêtres proposées ; le contrat accepte de 5 à 60 minutes. */
const FENETRES = [15, 30, 60] as const;
const GRAFANA = `${GRAFANA_RACINE}/d/market-services`;
export default function ObservabilitePage(): React.JSX.Element {
  const services = useRessource<ServiceHealth[]>("/api/dashboard/services", {
    rafraichirToutesLesMs: 15_000,
  });
  const flux = useRessource<StreamHealth[]>("/api/dashboard/stream", {
    rafraichirToutesLesMs: 15_000,
  });
  const [minutes, setMinutes] = useState<(typeof FENETRES)[number]>(15);
  const courbes = useRessource<ServicesTimeseries>(
    `/api/dashboard/services/timeseries?minutes=${minutes}`,
    { rafraichirToutesLesMs: 15_000 },
  );
  const lignes = services.donnees ?? [];

  const degrades = lignes.filter((ligne) => ligne.status !== "OK");
  const debit = lignes.reduce((somme, ligne) => somme + (ligne.requestsPerSecond ?? 0), 0);
  const pireLatence = lignes.reduce(
    (pire, ligne) => Math.max(pire, ligne.latencyP95Ms ?? 0),
    0,
  );

  return (
    <div css={styles.colonnes}>
      <Panel
        titre="Santé des services"
        source="Prometheus — métriques /metrics des services et de la gateway, fenêtre de 5 minutes"
        actions={
          services.donnees ? (
            <StatusBadge niveau={degrades.length > 0 ? "alerte" : "ok"}>
              {degrades.length > 0 ? `${degrades.length} à surveiller` : "tout est vert"}
            </StatusBadge>
          ) : undefined
        }
      >
        {services.donnees ? (
          <>
            <div css={styles.tuiles}>
              <StatTile
                libelle="Services collectés"
                valeur={formatNombre(lignes.length)}
                detail={`${lignes.filter((l) => l.up).length} joignable(s)`}
              />
              <StatTile
                libelle="Débit total"
                valeur={`${debit.toFixed(2)} req/s`}
                detail="toutes API confondues"
              />
              <StatTile
                libelle="p95 le plus lent"
                valeur={`${Math.round(pireLatence)} ms`}
                detail="la connexion vérifie un mot de passe en bcrypt : ~600 ms assumés"
              />
              <StatTile
                libelle="Services dégradés"
                valeur={formatNombre(degrades.length)}
                ton={degrades.length > 0 ? "alerte" : "neutre"}
              />
            </div>

            <DataTable
              legende="Santé de chaque service"
              cle={(ligne) => ligne.service}
              lignes={lignes}
              colonnes={[
                { titre: "Service", cellule: (ligne) => ligne.service },
                {
                  titre: "État",
                  cellule: (ligne) => (
                    <StatusBadge niveau={NIVEAUX[ligne.status]}>{ligne.status}</StatusBadge>
                  ),
                },
                {
                  titre: "Débit",
                  nombre: true,
                  cellule: (ligne) =>
                    ligne.requestsPerSecond === null || ligne.requestsPerSecond === undefined
                      ? "—"
                      : `${ligne.requestsPerSecond.toFixed(3)} req/s`,
                },
                {
                  titre: "Erreurs 5xx",
                  nombre: true,
                  cellule: (ligne) => formatPourcent(ligne.errorRatePct),
                },
                {
                  titre: "p95",
                  nombre: true,
                  cellule: (ligne) =>
                    ligne.latencyP95Ms === null || ligne.latencyP95Ms === undefined
                      ? "—"
                      : `${Math.round(ligne.latencyP95Ms)} ms`,
                },
              ]}
            />

            <p css={styles.note}>
              <code>KO</code> = la cible ne répond plus à la collecte ;{" "}
              <code>DEGRADE</code> = plus de 1 % de réponses 5xx ou un p95 au-dessus de
              1500 ms. Pour voir une alerte se déclencher pour de vrai :{" "}
              <code>python market.py observability --alerte</code> coupe un service et attend
              que Prometheus passe la règle en <code>firing</code>.
            </p>
          </>
        ) : (
          <EtatRessource {...services} />
        )}
      </Panel>

      <Panel
        titre="Les dernières minutes"
        source="Prometheus query_range — services (prom-client), gateway (métriques Traefik), résilience (orders-service)"
        actions={
          <div css={styles.fenetres} role="group" aria-label="Fenêtre affichée">
            {FENETRES.map((f) => (
              <button
                key={f}
                type="button"
                css={styles.fenetre(f === minutes)}
                aria-pressed={f === minutes}
                onClick={() => setMinutes(f)}
              >
                {f} min
              </button>
            ))}
            <a
              css={styles.lienGrafana}
              href={`${GRAFANA}?from=now-${minutes}m&to=now`}
              target="_blank"
              rel="noreferrer"
            >
              Ouvrir dans Grafana ↗
            </a>
          </div>
        }
      >
        {courbes.donnees ? <ServicesCharts courbes={courbes.donnees} /> : <EtatRessource {...courbes} />}
      </Panel>

      <Panel
        titre="Flux Kafka"
        source="Mesuré par les jobs d'ingestion — consumption/overview/stream-health/*.json"
      >
        {flux.donnees ? (
          <DataTable
            legende="Suivi des flux Kafka"
            cle={(ligne) => ligne.flux}
            lignes={flux.donnees}
            colonnes={[
              { titre: "Flux", cellule: (ligne) => ligne.flux },
              { titre: "Job", cellule: (ligne) => ligne.job },
              {
                titre: "Retard",
                nombre: true,
                cellule: (ligne) => (
                  <StatusBadge niveau={ligne.lagMessages > 0 ? "alerte" : "ok"}>
                    {`${formatNombre(ligne.lagMessages)} msg`}
                  </StatusBadge>
                ),
              },
              {
                titre: "Débit",
                nombre: true,
                cellule: (ligne) => `${ligne.messagesPerSecond ?? 0} msg/s`,
              },
              {
                titre: "Hors contrat",
                nombre: true,
                cellule: (ligne) => formatNombre(ligne.invalidMessages ?? 0),
              },
              { titre: "Dernier message", cellule: (ligne) => formatDateHeure(ligne.lastMessageAt) },
            ]}
          />
        ) : (
          <EtatRessource {...flux} />
        )}
      </Panel>

      <Panel
        titre="Aller plus loin"
        source="Tableaux de bord et traces provisionnés en fichiers versionnés (observability/)"
      >
        <ul css={styles.liens}>
          <li>
            <a href="http://localhost:3010" target="_blank" rel="noreferrer">
              Grafana
            </a>{" "}
            — trois tableaux de bord : santé des services, temps réel, traces et flux Kafka.
          </li>
          <li>
            <a href="http://localhost:9090/alerts" target="_blank" rel="noreferrer">
              Prometheus — règles d&apos;alerte
            </a>{" "}
            — dix règles, dont « service injoignable », « consommateur Kafka en retard » et « relevé de flux périmé ».
          </li>
          <li>
            Les <strong>traces</strong> se lisent dans Grafana &gt; Explore &gt; source Tempo.
            Tempo ne publie aucun port : il n&apos;est joignable que du réseau Docker.
          </li>
        </ul>
        <p css={styles.note}>
          Ces liens pointent vers <code>localhost</code> : la plateforme est locale et ses
          ports sont liés à <code>127.0.0.1</code>.
        </p>
      </Panel>
    </div>
  );
}
