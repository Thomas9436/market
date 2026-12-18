"use client";

import { useMemo, useRef, useState } from "react";
import { DataTable } from "../DataTable";
import * as styles from "./LineChart.styles";
import type { LineChartProps } from "./LineChart.types";

/** Largeur logique du tracé : le SVG s'étire à 100 %, le texte reste en HTML. */
const LARGEUR = 1000;

/** Une graduation « ronde » au-dessus du maximum : 1, 2 ou 5 × 10ⁿ. */
function plafondRond(maximum: number): number {
  if (maximum <= 0) return 1;
  const puissance = 10 ** Math.floor(Math.log10(maximum));
  for (const facteur of [1, 2, 2.5, 5, 10]) {
    if (facteur * puissance >= maximum) return facteur * puissance;
  }
  return 10 * puissance;
}

/**
 * Courbes dans le temps, en SVG pur (même choix que le graphique horaire : pas
 * de bibliothèque de 150 ko pour tracer des lignes).
 *
 * Un seul axe vertical, partant de zéro. Les instants viennent tels quels de
 * l'API ; un point `null` coupe la courbe au lieu d'être dessiné à zéro.
 * Survol : une ligne verticale et une infobulle donnent toutes les séries à
 * l'instant pointé. Le tableau repliable donne les mêmes chiffres au lecteur
 * d'écran et à qui veut la valeur exacte.
 */
export function LineChart({
  series,
  formatValeur,
  formatInstant,
  titre,
  aire = false,
  hauteur = 200,
  vide = "Aucune mesure sur la période.",
}: LineChartProps): React.JSX.Element {
  const cadre = useRef<HTMLDivElement>(null);
  const [survol, setSurvol] = useState<number | undefined>();

  const instants = useMemo(
    () => [...new Set(series.flatMap((s) => s.points.map((p) => p.t)))].sort((a, b) => a - b),
    [series],
  );
  const valeurs = series.flatMap((s) => s.points.map((p) => p.v)).filter((v): v is number => v !== null);

  if (instants.length === 0 || valeurs.length === 0) {
    return <p css={styles.pied}>{vide}</p>;
  }

  const plafond = plafondRond(Math.max(...valeurs));
  const debut = instants[0] as number;
  const fin = instants[instants.length - 1] as number;
  const x = (t: number): number => (fin === debut ? LARGEUR / 2 : ((t - debut) / (fin - debut)) * LARGEUR);
  const y = (v: number): number => hauteur - (v / plafond) * hauteur;

  const chemin = (points: LineChartProps["series"][number]["points"]): string => {
    let d = "";
    let leve = true;
    for (const p of points) {
      if (p.v === null) {
        leve = true;
        continue;
      }
      d += `${leve ? "M" : "L"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
      leve = false;
    }
    return d;
  };

  const instantSurvole = survol === undefined ? undefined : instants[survol];

  const bouger = (evenement: React.PointerEvent<HTMLDivElement>): void => {
    const zone = cadre.current?.getBoundingClientRect();
    if (!zone || zone.width === 0) return;
    const ratio = Math.min(1, Math.max(0, (evenement.clientX - zone.left) / zone.width));
    const cible = debut + ratio * (fin - debut);
    let meilleur = 0;
    instants.forEach((t, i) => {
      if (Math.abs(t - cible) < Math.abs((instants[meilleur] as number) - cible)) meilleur = i;
    });
    setSurvol(meilleur);
  };

  const graduations = [1, 0.5, 0];
  const reperesTemps = [debut, debut + (fin - debut) / 2, fin];

  return (
    <figure css={styles.figure} aria-label={titre}>
      {series.length > 1 ? (
        <ul css={styles.legende}>
          {series.map((s) => (
            <li key={s.cle}>
              <span css={styles.puce(s.couleur)} aria-hidden />
              {s.libelle}
            </li>
          ))}
        </ul>
      ) : null}

      <div css={styles.zone}>
        <div css={styles.axeY} style={{ height: hauteur }} aria-hidden>
          {graduations.map((g) => (
            <span key={g} css={styles.graduation(g * 100)}>
              {formatValeur(g * plafond)}
            </span>
          ))}
        </div>

        <div
          ref={cadre}
          css={styles.trace}
          style={{ height: hauteur }}
          onPointerMove={bouger}
          onPointerLeave={() => setSurvol(undefined)}
        >
          <svg
            css={styles.svg}
            viewBox={`0 0 ${LARGEUR} ${hauteur}`}
            preserveAspectRatio="none"
            role="presentation"
          >
            {graduations.map((g) => (
              <line
                key={g}
                css={styles.grille(g === 0)}
                x1={0}
                x2={LARGEUR}
                y1={y(g * plafond)}
                y2={y(g * plafond)}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {series.map((s) =>
              aire ? (
                <path
                  key={`${s.cle}-aire`}
                  d={`${chemin(s.points)}L${x(fin)},${hauteur}L${x(debut)},${hauteur}Z`}
                  fill={s.couleur}
                  opacity={0.12}
                />
              ) : null,
            )}
            {series.map((s) => (
              <path
                key={s.cle}
                d={chemin(s.points)}
                fill="none"
                stroke={s.couleur}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {instantSurvole !== undefined ? (
              <line
                css={styles.curseur}
                x1={x(instantSurvole)}
                x2={x(instantSurvole)}
                y1={0}
                y2={hauteur}
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>

          {instantSurvole !== undefined
            ? series.map((s) => {
                const point = s.points.find((p) => p.t === instantSurvole);
                return point && point.v !== null ? (
                  <span
                    key={s.cle}
                    css={styles.marqueur(s.couleur)}
                    style={{
                      left: `${(x(instantSurvole) / LARGEUR) * 100}%`,
                      top: `${(y(point.v) / hauteur) * 100}%`,
                    }}
                  />
                ) : null;
              })
            : null}

          {instantSurvole !== undefined ? (
            <div
              css={styles.infobulle(x(instantSurvole) / LARGEUR > 0.6)}
              style={{ left: `${(x(instantSurvole) / LARGEUR) * 100}%` }}
              role="status"
            >
              <strong>{formatInstant(instantSurvole)}</strong>
              {series.map((s) => {
                const point = s.points.find((p) => p.t === instantSurvole);
                return (
                  <span key={s.cle} css={styles.ligneInfobulle}>
                    <span css={styles.puce(s.couleur)} aria-hidden />
                    {series.length > 1 ? `${s.libelle} ` : ""}
                    <b>{point && point.v !== null ? formatValeur(point.v) : "—"}</b>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>

        <div />
        <div css={styles.axeX} aria-hidden>
          {reperesTemps.map((t, i) => (
            <span key={i}>{formatInstant(t)}</span>
          ))}
        </div>
      </div>

      <details css={styles.volet}>
        <summary>Voir les valeurs</summary>
        <DataTable
          legende={titre}
          cle={(t) => String(t)}
          lignes={[...instants].reverse()}
          colonnes={[
            { titre: "Instant", cellule: (t) => formatInstant(t) },
            ...series.map((s) => ({
              titre: s.libelle,
              nombre: true,
              cellule: (t: number) => {
                const point = s.points.find((p) => p.t === t);
                return point && point.v !== null ? formatValeur(point.v) : "—";
              },
            })),
          ]}
        />
      </details>
    </figure>
  );
}
