"use client";

import { useState } from "react";
import { formatAnciennete, formatDateHeure, formatNombre } from "@/utils/dashboard";
import { DataTable } from "../DataTable";
import { StatusBadge } from "../StatusBadge";
import * as styles from "./LakehousePanel.styles";
import type { LakehousePanelProps } from "./LakehousePanel.types";

const ZONES = ["raw", "staging", "curated", "consumption"] as const;

/** Libellés des tables dont l'historique Delta est servi. */
const TABLES: Record<string, string> = {
  "curated/postgres/stock": "Stock (photo batch, celle du time-travel)",
  "staging/stock-live": "Stock courant tenu par le flux",
  "raw/order-events": "Événements des commandes reçus de Kafka",
};

/** « non — un code opaque » → non ; tout le reste est à surveiller. */
const contientDesDonneesPersonnelles = (texte: string): boolean =>
  !texte.trim().toLowerCase().startsWith("non");

/**
 * Le Lakehouse derrière l'écran (volet 2) : les quatre zones et leurs règles,
 * le catalogue de données (origine, responsable, données personnelles,
 * fraîcheur mesurée) et l'historique Delta d'une table — ce qui rend le
 * time-travel possible, montré ici sans terminal.
 */
export function LakehousePanel({ lac }: LakehousePanelProps): React.JSX.Element {
  const [zone, setZone] = useState<string>("consumption");
  const [table, setTable] = useState<string>(lac.history[0]?.table ?? "");

  const jeux = lac.datasets.filter((j) => j.zone === zone);
  const historique = lac.history.find((h) => h.table === table);
  const precedente = historique?.versions[1]?.version;

  return (
    <>
      {lac.uncataloged.length > 0 ? (
        <p css={styles.alerte} role="status">
          ⚠️ {lac.uncataloged.length} table(s) publiée(s) sans fiche au catalogue :{" "}
          {lac.uncataloged.join(", ")}.
        </p>
      ) : null}

      <ul css={styles.zones} aria-label="Zones du Data Lake">
        {ZONES.map((nom) => {
          const fiche = lac.zones.find((z) => z.zone === nom);
          return (
            <li key={nom}>
              <button
                type="button"
                css={styles.zone(zone === nom)}
                aria-pressed={zone === nom}
                onClick={() => setZone(nom)}
              >
                <span css={styles.nomZone}>{nom}</span>
                <span css={styles.compte}>{formatNombre(fiche?.datasets ?? 0)} jeu(x) de données</span>
                <span css={styles.regle}>{fiche?.rule ?? ""}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div css={styles.deux}>
        <section>
          <p css={styles.sousTitre}>Catalogue de données — zone {zone}</p>
          <DataTable
            legende={`Catalogue de données de la zone ${zone}`}
            cle={(j) => j.path}
            lignes={jeux}
            vide="Aucun jeu de données déclaré dans cette zone."
            colonnes={[
              {
                titre: "Jeu de données",
                cellule: (j) => (
                  <>
                    <span css={styles.chemin}>{j.path}</span>
                    <span css={styles.discret} title={j.description}>
                      {j.source}
                    </span>
                  </>
                ),
              },
              { titre: "Responsable", cellule: (j) => j.owner },
              {
                titre: "Perso.",
                cellule: (j) => (
                  <span title={j.personalData}>
                    <StatusBadge niveau={contientDesDonneesPersonnelles(j.personalData) ? "alerte" : "ok"}>
                      {contientDesDonneesPersonnelles(j.personalData) ? "oui" : "non"}
                    </StatusBadge>
                  </span>
                ),
              },
              {
                titre: "Mis à jour",
                cellule: (j) =>
                  j.lastUpdatedAt ? (
                    formatAnciennete(j.lastUpdatedAt)
                  ) : (
                    <StatusBadge niveau="inconnu">{j.state}</StatusBadge>
                  ),
              },
              { titre: "Lignes", nombre: true, cellule: (j) => (j.rows == null ? "—" : formatNombre(j.rows)) },
            ]}
          />
        </section>

        <section>
          <p css={styles.sousTitre}>Historique Delta</p>
          <select
            css={styles.choix}
            aria-label="Table dont afficher l'historique"
            value={table}
            onChange={(e) => setTable(e.target.value)}
          >
            {lac.history.map((h) => (
              <option key={h.table} value={h.table}>
                {TABLES[h.table] ?? h.table}
              </option>
            ))}
          </select>
          {historique && historique.versions.length > 0 ? (
            <>
              <ol css={styles.versions} aria-label={`Versions de ${historique.table}`}>
                {historique.versions.map((v) => (
                  <li key={v.version}>
                    <span css={styles.version}>v{v.version}</span> · {v.operation}
                    {v.rowsWritten != null ? ` · ${formatNombre(v.rowsWritten)} ligne(s)` : ""}
                    <span css={styles.discret}>{formatDateHeure(v.timestamp)}</span>
                  </li>
                ))}
              </ol>
              {precedente !== undefined ? (
                <code css={styles.code}>
                  {`spark.read.format("delta")\n  .option("versionAsOf", ${precedente})\n  .load("s3a://${historique.table}/")`}
                </code>
              ) : null}
            </>
          ) : (
            <p css={styles.regle}>Aucune version lisible pour cette table.</p>
          )}
        </section>
      </div>

      <p css={styles.pied}>
        Catalogue mesuré {formatAnciennete(lac.catalogGeneratedAt)} par <code>data_catalog.py</code> ;
        l&apos;historique est relu dans le journal <code>_delta_log</code> à chaque affichage. Une
        version n&apos;est jamais réécrite : c&apos;est ce qui permet de relire la table telle
        qu&apos;elle était (<code>python market.py time-travel</code>).
      </p>
    </>
  );
}
