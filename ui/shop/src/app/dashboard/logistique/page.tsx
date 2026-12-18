"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DataTable,
  EtatRessource,
  LakehousePanel,
  Panel,
  StatTile,
  StatusBadge,
  StockAdjust,
  type ProduitEnTension,
} from "@/features/dashboard";
import { useProductNames } from "@/hooks/useProductNames";
import { useRessource } from "@/hooks/useRessource";
import { useStockProduit } from "@/hooks/useStockProduit";
import type { AlertsSnapshot, LakehouseOverview, WarehouseStatus } from "@/services/dashboard.types";
import { formatAnciennete, formatDateHeure, formatNombre, formatPourcent } from "@/utils/dashboard";
import * as styles from "./page.styles";

/**
 * Onglet 4 — Logistique.
 *
 * Taux de remplissage = stock ÷ capacité, par entrepôt, avec le seuil d'alerte
 * **propre à chaque entrepôt** (`alertThresholdPct`) : un entrepôt frais ne
 * sature pas au même niveau qu'un entrepôt sec.
 *
 * Le chiffre vient du flux de stock (Kafka → Spark → `consumption`), complété
 * par la photo batch pour les produits qui n'ont pas bougé : un message
 * `stock_changed` ne porte que le couple (produit, entrepôt) concerné, donc le
 * flux seul ne connaîtrait pas le reste du stock (ADR-012). `lastEventAt` dit
 * la fraîcheur réelle, entrepôt par entrepôt.
 */
export default function LogistiquePage(): React.JSX.Element {
  const entrepots = useRessource<WarehouseStatus[]>("/api/dashboard/logistics", {
    // Alimenté par le flux de stock en continu : relu sans recharger la page.
    rafraichirToutesLesMs: 15_000,
  });
  const lignes = entrepots.donnees ?? [];

  // Ajustement du stock : les produits en tension viennent des alertes du flux,
  // et `?produit=6` (lien depuis la Vue d'ensemble) en présélectionne un.
  const alertes = useRessource<AlertsSnapshot>("/api/dashboard/alerts", {
    rafraichirToutesLesMs: 15_000,
  });
  // Le lac derrière l'onglet : l'historique Delta bouge à chaque passage du
  // flux de stock, d'où la même relecture.
  const lac = useRessource<LakehouseOverview>("/api/dashboard/lakehouse", {
    rafraichirToutesLesMs: 15_000,
  });
  const [produitChoisi, setProduitChoisi] = useState<number | undefined>();
  useEffect(() => {
    const demande = Number(new URLSearchParams(window.location.search).get("produit"));
    if (Number.isInteger(demande) && demande > 0) setProduitChoisi(demande);
  }, []);
  const ajustement = useStockProduit(produitChoisi);
  const enTensionBrut = useMemo(
    () =>
      (alertes.donnees?.alerts ?? [])
        .filter((a) => a.productId && (a.kind === "OUT_OF_STOCK" || a.kind === "NEAR_STOCKOUT"))
        .slice(0, 8),
    [alertes.donnees],
  );
  const noms = useProductNames(
    useMemo(() => enTensionBrut.map((a) => a.productId as number), [enTensionBrut]),
  );
  const enTension: ProduitEnTension[] = enTensionBrut.map((a) => ({
    productId: a.productId as number,
    libelle: noms[a.productId as number]?.name ?? `Produit ${a.productId}`,
    disponible: a.available,
  }));
  const codesEntrepots = Object.fromEntries(lignes.map((l) => [l.warehouseId, l.code]));

  const satures = lignes.filter((ligne) => ligne.overCapacityThreshold === true);
  const totalStock = lignes.reduce((somme, ligne) => somme + (ligne.unitsInStock ?? 0), 0);
  const totalCapacite = lignes.reduce((somme, ligne) => somme + (ligne.capacityUnits ?? 0), 0);
  const plusRecent = lignes
    .map((ligne) => ligne.lastEventAt)
    .filter((date): date is string => Boolean(date))
    .sort()
    .at(-1);

  return (
    <div css={styles.colonnes}>
      <Panel
        titre="Remplissage des entrepôts"
        source="Flux Kafka market.stock.events → Spark → consumption/inventory-current (complété par la photo batch curated/postgres/stock, ADR-012)"
        actions={
          entrepots.donnees ? (
            <StatusBadge niveau={satures.length > 0 ? "alerte" : "ok"}>
              {`dernier mouvement ${formatAnciennete(plusRecent)}`}
            </StatusBadge>
          ) : undefined
        }
      >
        {entrepots.donnees ? (
          <>
            <div css={styles.tuiles}>
              <StatTile libelle="Entrepôts" valeur={formatNombre(lignes.length)} />
              <StatTile
                libelle="Unités en stock"
                valeur={formatNombre(totalStock)}
                detail={`capacité totale ${formatNombre(totalCapacite)}`}
              />
              <StatTile
                libelle="Remplissage global"
                valeur={formatPourcent(
                  totalCapacite > 0 ? (100 * totalStock) / totalCapacite : null,
                )}
              />
              <StatTile
                libelle="Entrepôts saturés"
                valeur={formatNombre(satures.length)}
                detail={satures.map((ligne) => ligne.code).join(", ") || "aucun au-dessus du seuil"}
                ton={satures.length > 0 ? "alerte" : "neutre"}
              />
            </div>

            <DataTable
              legende="Taux de remplissage par entrepôt"
              vide="Aucun entrepôt : le batch Lakehouse n'a pas encore tourné."
              cle={(ligne) => String(ligne.warehouseId)}
              lignes={lignes}
              colonnes={[
                { titre: "Entrepôt", cellule: (ligne) => ligne.code },
                {
                  titre: "Stock",
                  nombre: true,
                  cellule: (ligne) => formatNombre(ligne.unitsInStock),
                },
                {
                  titre: "Capacité",
                  nombre: true,
                  cellule: (ligne) => formatNombre(ligne.capacityUnits),
                },
                {
                  titre: "Remplissage",
                  cellule: (ligne) => (
                    <span css={styles.jauge} aria-hidden="true">
                      <span
                        css={styles.remplissage(
                          ligne.fillRatePct ?? 0,
                          ligne.overCapacityThreshold === true,
                        )}
                      />
                    </span>
                  ),
                },
                {
                  titre: "Taux",
                  nombre: true,
                  cellule: (ligne) => formatPourcent(ligne.fillRatePct),
                },
                {
                  titre: "Seuil",
                  nombre: true,
                  cellule: (ligne) => formatPourcent(ligne.alertThresholdPct),
                },
                {
                  titre: "État",
                  cellule: (ligne) => (
                    <StatusBadge niveau={ligne.overCapacityThreshold ? "alerte" : "ok"}>
                      {ligne.overCapacityThreshold ? "SATURÉ" : "OK"}
                    </StatusBadge>
                  ),
                },
                {
                  titre: "Dernier mouvement",
                  cellule: (ligne) => formatDateHeure(ligne.lastEventAt),
                },
              ]}
            />

            <p css={styles.note}>
              Ces taux doivent être identiques à ceux de la vue SQL{" "}
              <code>inventory.v_warehouse_fill</code> : <code>python market.py stream-stock</code>{" "}
              imprime les deux côte à côte. Le seuil d&apos;alerte est celui de chaque entrepôt,
              pas une valeur unique codée dans l&apos;écran.
            </p>
          </>
        ) : (
          <EtatRessource {...entrepots} />
        )}
      </Panel>

      <Panel
        titre="Ajuster un stock"
        source="PUT /v1/inventory/{productId} (API Stock, verrou optimiste If-Match) → outbox → Kafka market.stock.events → Spark → alertes"
      >
        <StockAdjust
          enTension={enTension}
          codesEntrepots={codesEntrepots}
          produitChoisi={produitChoisi}
          onChoisir={setProduitChoisi}
          stock={ajustement.stock}
          chargement={ajustement.chargement}
          erreur={ajustement.erreur}
          succes={ajustement.succes}
          envoi={ajustement.envoi}
          onAjuster={(ligne, quantite, motif) => void ajustement.ajuster(ligne, quantite, motif)}
        />
        <p css={styles.note}>
          Réservé aux rôles <code>admin</code> et <code>logistics</code> par le contrat de l&apos;API
          Stock : un <code>analyst</code> voit le formulaire et reçoit le 403 du service, pas un
          bouton grisé. Le produit sort des alertes au prochain relevé du flux (≈ 15 s à 1 min).
        </p>
      </Panel>

      <Panel
        titre="Le Lakehouse derrière cet onglet"
        source="MinIO + Delta Lake : consumption/catalog/data-catalog.json (data_catalog.py) et journaux _delta_log des tables"
        actions={
          lac.donnees ? (
            <StatusBadge niveau={lac.donnees.uncataloged.length > 0 ? "alerte" : "ok"}>
              {`${formatNombre(lac.donnees.datasets.length)} jeux catalogués`}
            </StatusBadge>
          ) : undefined
        }
      >
        {lac.donnees ? <LakehousePanel lac={lac.donnees} /> : <EtatRessource {...lac} />}
      </Panel>
    </div>
  );
}
