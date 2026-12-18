"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  ConversionFunnel,
  DataTable,
  EtatRessource,
  HourlyOrdersChart,
  Panel,
  SalesHistory,
  StatTile,
  StatusBadge,
} from "@/features/dashboard";
import { useProductNames } from "@/hooks/useProductNames";
import { useSession } from "@/hooks/useSession";
import { useRessource } from "@/hooks/useRessource";
import type {
  AlertsSnapshot,
  DashboardSummary,
  OverviewOrders,
  SalesHistory as HistoriqueVentes,
  ShopActivity,
  StockAlert,
  StreamHealth,
} from "@/services/dashboard.types";
import {
  aujourdHui,
  formatAnciennete,
  formatDateHeure,
  formatIntervalle,
  formatNombre,
  formatPourcent,
  niveauFraicheur,
} from "@/utils/dashboard";
import { formatPriceCents } from "@/utils/price";
import * as styles from "./page.styles";

/** Le code de l'alerte reste au survol ; l'écran, lui, parle français. */
const LIBELLE_ALERTE: Record<string, string> = {
  OUT_OF_STOCK: "Rupture",
  NEAR_STOCKOUT: "Rupture proche",
  WAREHOUSE_SATURATED: "Entrepôt saturé",
};

/** Relecture des relevés : un peu plus que le micro-lot des flux (5 s). */
const RAFRAICHISSEMENT_MS = 15_000;

/** Ce que dit l'encadré « Chiffres du jour » de son origine. */
function origineChiffresDuJour(jour: DashboardSummary | undefined): string {
  if (!jour) return "Flux Kafka → Spark (temps réel), ou batch Lakehouse en repli";
  const { orders, stock } = jour.sources;
  if (orders.kind === "stream" && stock.kind === "stream") {
    return (
      "Temps réel — order_paid et stock_changed (Kafka) → Spark → " +
      "orders-daily-live.json et stock-alerts.json ; socle batch fusionné sans doublon (order_id)"
    );
  }
  if (orders.kind === "batch" && stock.kind === "batch") {
    return "Batch Lakehouse — consumption/overview/summary.json (python market.py lake-run)";
  }
  return `Ventes : ${orders.kind === "stream" ? "flux" : "batch"} (${orders.job}) · Stock : ${
    stock.kind === "stream" ? "flux" : "batch"
  } (${stock.job})`;
}

/**
 * Onglet 1 — Vue d'ensemble.
 *
 * Cinq relevés, cinq origines différentes, et chaque encadré dit laquelle :
 * c'est la question du jury (« d'où vient ce chiffre ? »), elle est donc
 * répondue à l'écran et pas seulement dans le dossier.
 *
 * Les relevés sont lus **séparément** et non en un seul appel : si le flux des
 * clics n'a pas encore tourné, son encadré passe en 503 et les quatre autres
 * restent affichés. Un écran qui tombe en entier parce qu'un job manque n'est
 * pas utilisable en démonstration.
 */
export default function VueEnsemblePage(): React.JSX.Element {
  // Les flux Spark republient en continu : l'écran les relit tout seul, pour
  // qu'une commande passée pendant la démo apparaisse sans recharger la page.
  const direct = { rafraichirToutesLesMs: RAFRAICHISSEMENT_MS };
  // Lien « Ajuster » des alertes : seulement pour qui a l'onglet
  // Logistique (le serveur le dit dans `allowedTabs`, l'écran ne devine rien).
  const { peutVoir } = useSession();
  const resume = useRessource<DashboardSummary>("/api/dashboard/summary", direct);
  const horaire = useRessource<OverviewOrders>("/api/dashboard/overview/orders", direct);
  const alertes = useRessource<AlertsSnapshot>("/api/dashboard/alerts", direct);
  const boutique = useRessource<ShopActivity>("/api/dashboard/shop-activity", direct);
  const flux = useRessource<StreamHealth[]>("/api/dashboard/stream", direct);
  // Publié par le batch : pas de relecture toutes les 15 s.
  const historique = useRessource<HistoriqueVentes>("/api/dashboard/sales-history");
  const idsTop = useMemo(
    () => historique.donnees?.topProducts.map((p) => p.productId) ?? [],
    [historique.donnees],
  );
  const nomsTop = useProductNames(idsTop);

  // Les 12 alertes affichées, nommées en une seule requête au catalogue.
  const alertesAffichees = useMemo(
    () => alertes.donnees?.alerts.slice(0, 12) ?? [],
    [alertes.donnees],
  );
  const idsAlertes = useMemo(
    () =>
      alertesAffichees
        .map((alerte) => alerte.productId)
        .filter((id): id is number => typeof id === "number"),
    [alertesAffichees],
  );
  const nomsProduits = useProductNames(idsAlertes);

  const jour = resume.donnees;
  const activite = boutique.donnees;

  return (
    <div css={styles.colonnes}>
      <Panel
        titre="Chiffres du jour"
        source={origineChiffresDuJour(jour)}
        actions={
          jour ? (
            jour.sources.orders.kind === "stream" ? (
              // Le flux republie au moins chaque minute : au-delà de 5 min,
              // c'est qu'il est arrêté (python market.py live --etat).
              <StatusBadge niveau={niveauFraicheur(jour.generatedAt, 5)}>
                {`temps réel · ${formatAnciennete(jour.generatedAt)}`}
              </StatusBadge>
            ) : (
              // Repli sur le batch, qui tourne une fois par jour : au-delà de
              // 24 h le relevé n'est pas faux, il est périmé.
              <StatusBadge niveau={niveauFraicheur(jour.generatedAt, 24 * 60)}>
                {`batch · publié ${formatAnciennete(jour.generatedAt)}`}
              </StatusBadge>
            )
          ) : undefined
        }
      >
        {jour ? (
          <>
            <div css={styles.tuiles}>
              <StatTile
                libelle="Commandes payées"
                valeur={formatNombre(jour.orders.count)}
                detail={
                  jour.sources.orders.kind === "stream"
                    ? `dont ${formatNombre(jour.sources.orders.ordersFromStream ?? 0)} reçue(s) en direct par le flux`
                    : undefined
                }
              />
              <StatTile
                libelle="Chiffre d'affaires"
                valeur={formatPriceCents(jour.orders.revenueCents)}
                detail={`${formatNombre(jour.orders.unitsSold)} article(s) vendu(s)`}
              />
              <StatTile
                libelle="Panier moyen"
                valeur={
                  jour.orders.averageBasketCents === null
                    ? "—"
                    : formatPriceCents(jour.orders.averageBasketCents)
                }
              />
              <StatTile
                libelle="Taux de rupture"
                valeur={formatPourcent(jour.stock.stockoutRatePct)}
                detail={`${formatNombre(jour.stock.outOfStock)} produit(s) sans stock sur ${formatNombre(jour.stock.productsTracked)} suivis`}
                ton={jour.stock.outOfStock > 0 ? "alerte" : "neutre"}
              />
            </div>
            <Rapprochement jour={jour} />
            {jour.day !== aujourdHui() ? (
              <p css={styles.note} role="status">
                ⚠️ Ces chiffres décrivent le <strong>{jour.day}</strong>, pas aujourd&apos;hui
                ({aujourdHui()}).
              </p>
            ) : null}
            <p css={styles.note}>
              Journée observée : {jour.day} ({jour.timezone}). Commandes comptées au{" "}
              <strong>paiement</strong>, comme le chiffre d&apos;affaires. Entrepôts saturés :{" "}
              {jour.warehouses.saturated} sur {jour.warehouses.total}
              {jour.warehouses.saturatedCodes.length > 0
                ? ` (${jour.warehouses.saturatedCodes.join(", ")})`
                : ""}
              .
            </p>
          </>
        ) : (
          <EtatRessource {...resume} />
        )}
      </Panel>

      <Panel
        titre="Commandes par heure"
        source="Flux Kafka market.orders.events → Spark → consumption/overview/orders-hourly.json, rapproché de PostgreSQL heure par heure (ADR-013)"
        actions={
          horaire.donnees ? (
            <StatusBadge niveau={horaire.donnees.day === aujourdHui() ? "ok" : "alerte"}>
              {horaire.donnees.day === aujourdHui()
                ? "temps réel · aujourd'hui"
                : `relevé du ${horaire.donnees.day}`}
            </StatusBadge>
          ) : undefined
        }
      >
        {horaire.donnees ? (
          <HourlyOrdersChart
            heures={horaire.donnees.hourlyOrders}
            timezone={horaire.donnees.timezone}
          />
        ) : (
          <EtatRessource {...horaire} />
        )}
      </Panel>

      <Panel
        titre="Ventes des 30 derniers jours"
        source="Batch PySpark : agrégats de ventes rapprochés de PostgreSQL → consumption/overview/sales-history.json (sales_history.py)"
        actions={
          historique.donnees ? (
            <StatusBadge niveau={niveauFraicheur(historique.donnees.generatedAt, 24 * 60)}>
              {`batch · publié ${formatAnciennete(historique.donnees.generatedAt)}`}
            </StatusBadge>
          ) : undefined
        }
      >
        {historique.donnees ? (
          <SalesHistory historique={historique.donnees} nomsProduits={nomsTop} />
        ) : (
          <EtatRessource {...historique} />
        )}
      </Panel>

      <div css={styles.deux}>
        <Panel
          titre="Alertes de stock en direct"
          source="Flux Kafka market.stock.events → consumption/overview/stock-alerts.json (ADR-012)"
          actions={
            alertes.donnees ? (
              <StatusBadge niveau={niveauFraicheur(alertes.donnees.generatedAt, 60)}>
                {`publié ${formatAnciennete(alertes.donnees.generatedAt)}`}
              </StatusBadge>
            ) : undefined
          }
        >
          {alertes.donnees ? (
            <>
              <div css={styles.tuilesSerrees}>
                <StatTile
                  libelle="Ruptures"
                  valeur={formatNombre(alertes.donnees.counts.outOfStock)}
                  ton={alertes.donnees.counts.outOfStock > 0 ? "critique" : "neutre"}
                />
                <StatTile
                  libelle="Ruptures proches"
                  valeur={formatNombre(alertes.donnees.counts.nearStockout)}
                  ton={alertes.donnees.counts.nearStockout > 0 ? "alerte" : "neutre"}
                />
                <StatTile
                  libelle="Entrepôts saturés"
                  valeur={formatNombre(alertes.donnees.counts.warehousesSaturated)}
                  ton={alertes.donnees.counts.warehousesSaturated > 0 ? "alerte" : "neutre"}
                />
              </div>
              <p css={styles.note}>
                Maille <strong>produit, tous entrepôts confondus</strong> : la question posée
                est « ce produit risque-t-il de manquer ? ».{" "}
                <code>GET /v1/inventory/low-stock</code> répond par ligne de stock, ses
                chiffres sont plus élevés et ce n&apos;est pas une incohérence.
              </p>
              <DataTable
                legende="Alertes de stock"
                vide="Aucune alerte : aucun produit au-dessous de son stock de sécurité."
                cle={(ligne) =>
                  `${ligne.kind}-${ligne.productId ?? ligne.warehouseId ?? ligne.code}`
                }
                lignes={alertesAffichees}
                colonnes={[
                  {
                    // Une seule pastille : sa COULEUR dit la gravité, son texte
                    // le type. Deux colonnes séparées débordaient du panneau.
                    titre: "Alerte",
                    cellule: (ligne) => (
                      <StatusBadge
                        niveau={ligne.severity === "CRITIQUE" ? "critique" : "alerte"}
                        code={`${ligne.severity} · ${ligne.kind}`}
                      >
                        {LIBELLE_ALERTE[ligne.kind] ?? ligne.kind}
                      </StatusBadge>
                    ),
                  },
                  {
                    titre: "Objet",
                    cellule: (ligne) => {
                      if (!ligne.productId) return ligne.code ?? "—";
                      const nom = nomsProduits[ligne.productId];
                      // Tant que le catalogue n'a pas répondu, l'identifiant
                      // fait l'affaire : l'alerte s'affiche sans l'attendre.
                      return nom ? `${nom.name} (${ligne.productId})` : `produit ${ligne.productId}`;
                    },
                  },
                  {
                    titre: "Disponible",
                    nombre: true,
                    cellule: (ligne) =>
                      ligne.available ?? (ligne.fillRatePct ? `${ligne.fillRatePct} %` : "—"),
                  },
                  {
                    titre: "Vu le",
                    cellule: (ligne) => formatDateHeure(ligne.lastEventAt),
                  },
                  ...(peutVoir("logistics")
                    ? [
                        {
                          titre: "",
                          cellule: (ligne: StockAlert) =>
                            ligne.productId ? (
                              <Link
                                css={styles.lienAction}
                                href={`/dashboard/logistique?produit=${ligne.productId}`}
                                aria-label={`Ajuster le stock du produit ${ligne.productId}`}
                              >
                                Ajuster →
                              </Link>
                            ) : null,
                        },
                      ]
                    : []),
                ]}
              />
            </>
          ) : (
            <EtatRessource {...alertes} />
          )}
        </Panel>

        <Panel
          titre="Paniers abandonnés et fraude"
          source="Flux Kafka market.shop.clicks → fenêtres de session → consumption/overview/shop-activity.json (ADR-014)"
          actions={
            activite ? (
              <StatusBadge niveau={niveauFraicheur(activite.generatedAt, 60)}>
                {`publié ${formatAnciennete(activite.generatedAt)}`}
              </StatusBadge>
            ) : undefined
          }
        >
          {activite ? (
            <>
              <div css={styles.tuilesSerrees}>
                <StatTile
                  libelle="Paniers abandonnés"
                  valeur={formatNombre(activite.counts.abandonedCarts)}
                  detail={`sur ${formatNombre(activite.funnel.sessionsWithCart)} session(s) avec panier`}
                  ton={activite.counts.abandonedCarts > 0 ? "alerte" : "neutre"}
                />
                <StatTile
                  libelle="Taux d'abandon"
                  valeur={formatPourcent(activite.funnel.abandonRatePct)}
                />
                <StatTile
                  libelle="Pics de fraude"
                  valeur={formatNombre(activite.counts.fraudSpikes)}
                  ton={activite.counts.fraudSpikes > 0 ? "critique" : "neutre"}
                />
              </div>
              <p css={styles.note}>
                {formatNombre(activite.funnel.closedSessions)} session(s) close(s) jugée(s) —
                une session encore ouverte n&apos;est <strong>pas</strong> un abandon : un
                visiteur qui vient d&apos;ajouter au panier est en train d&apos;acheter. Fenêtre
                de session {activite.window.sessionGap}, watermark {activite.window.watermark}.
              </p>
              <ConversionFunnel
                etapes={[
                  {
                    libelle: "Sessions closes",
                    valeur: activite.funnel.closedSessions,
                    detail: "visites dont la fenêtre de session est fermée",
                  },
                  {
                    libelle: "Avec panier",
                    valeur: activite.funnel.sessionsWithCart,
                    detail: "au moins un ajout au panier",
                  },
                  {
                    libelle: "Passage en caisse",
                    valeur: activite.funnel.checkoutsStarted,
                    detail: "formulaire de commande ouvert",
                  },
                ]}
              />
              <h3 css={styles.sousTitre}>Pics de fraude</h3>
              <DataTable
                legende="Pics de fraude détectés"
                vide="Aucun pic de fraude : moins de 3 refus de paiement pour un même client en 15 minutes."
                cle={(ligne) => `${ligne.customerRef}-${ligne.windowStart}`}
                lignes={activite.fraudSpikes}
                colonnes={[
                  {
                    titre: "Gravité",
                    cellule: (ligne) => (
                      <StatusBadge niveau="critique" code={ligne.severity}>
                        Critique
                      </StatusBadge>
                    ),
                  },
                  { titre: "Client", cellule: (ligne) => ligne.customerRef },
                  { titre: "Refus", nombre: true, cellule: (ligne) => ligne.refusedCount },
                  {
                    titre: "Montant tenté",
                    nombre: true,
                    cellule: (ligne) => formatPriceCents(ligne.refusedCents ?? 0),
                  },
                  {
                    titre: "Fenêtre",
                    cellule: (ligne) =>
                      formatIntervalle(ligne.windowStart, ligne.windowEnd),
                  },
                ]}
              />
              <h3 css={styles.sousTitre}>Derniers paniers abandonnés</h3>
              <DataTable
                legende="Paniers abandonnés les plus récents"
                vide="Aucun panier abandonné sur les sessions closes."
                cle={(ligne) => ligne.sessionId}
                lignes={activite.abandonedCarts.slice(0, 8)}
                colonnes={[
                  {
                    titre: "Session",
                    // Les 10 premiers caractères suffisent à distinguer deux
                    // sessions à l'écran ; c'est un code aléatoire, pas une
                    // donnée personnelle.
                    cellule: (ligne) => ligne.sessionId.slice(0, 10),
                  },
                  { titre: "Articles", nombre: true, cellule: (ligne) => ligne.unitsInCart ?? "—" },
                  { titre: "Clics", nombre: true, cellule: (ligne) => ligne.clicks ?? "—" },
                  {
                    titre: "Dernière activité",
                    cellule: (ligne) => formatDateHeure(ligne.lastSeenAt),
                  },
                ]}
              />
            </>
          ) : (
            <EtatRessource {...boutique} />
          )}
        </Panel>
      </div>

      <Panel
        titre="Suivi des flux Kafka"
        source="Mesuré par les jobs d'ingestion eux-mêmes — consumption/overview/stream-health/*.json"
        actions={
          flux.donnees && flux.donnees.length > 0 ? (
            // Le relevé le plus ANCIEN des trois : si un seul flux n'a pas
            // tourné, la pastille doit le dire — faire la moyenne masquerait
            // précisément le flux en panne.
            <StatusBadge
              niveau={niveauFraicheur(
                flux.donnees
                  .map((f) => f.generatedAt)
                  .sort()[0],
                60,
              )}
            >
              {`${flux.donnees.length} flux · plus ancien ${formatAnciennete(
                flux.donnees.map((f) => f.generatedAt).sort()[0],
              )}`}
            </StatusBadge>
          ) : undefined
        }
      >
        {flux.donnees ? (
          <>
            <DataTable
              legende="Santé des flux Kafka"
              cle={(ligne) => ligne.flux}
              lignes={flux.donnees}
              colonnes={[
                { titre: "Flux", cellule: (ligne) => ligne.flux },
                { titre: "Topic", cellule: (ligne) => ligne.topic },
                {
                  titre: "Publiés",
                  nombre: true,
                  cellule: (ligne) => formatNombre(ligne.messagesPublished),
                },
                {
                  titre: "Ingérés",
                  nombre: true,
                  cellule: (ligne) => formatNombre(ligne.messagesIngested),
                },
                {
                  titre: "Doublons écartés",
                  nombre: true,
                  cellule: (ligne) => formatNombre(ligne.duplicatesKept ?? 0),
                },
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
                {
                  titre: "Dernier message",
                  cellule: (ligne) => formatDateHeure(ligne.lastMessageAt),
                },
              ]}
            />
            <p css={styles.note}>
              Le retard est mesuré par le job lui-même : les jobs Spark gardent leurs offsets
              dans leur <strong>checkpoint</strong>, pas dans un groupe de consommateurs — il
              ne pouvait donc pas venir de <code>kafka-exporter</code>. Le débit est celui de
              la dernière minute d&apos;activité du topic, pas la vitesse de rattrapage du job.
            </p>
          </>
        ) : (
          <EtatRessource {...flux} />
        )}
      </Panel>
    </div>
  );
}

/**
 * Preuve affichée sous les chiffres du jour : le flux a été rapproché de
 * PostgreSQL, jour par jour, avec la requête du batch. Un écart n'est pas
 * caché : il est nommé, avec les deux comptes.
 */
function Rapprochement({ jour }: { jour: DashboardSummary }): React.JSX.Element | null {
  const r = jour.reconciliation;
  if (jour.sources.orders.kind !== "stream" || !r) return null;
  const courant = r.currentDay;
  const enCours = courant
    ? ` Aujourd'hui : ${formatNombre(courant.orders)} côté flux, ${formatNombre(courant.postgresOrders)} en base${
        courant.matches ? "" : " (une commande peut être en base avant d'être dans le topic)"
      }.`
    : "";
  if (r.closedDaysMatch) {
    return (
      <p css={styles.note} data-rapprochement="ok">
        ✓ Rapproché de PostgreSQL {formatAnciennete(r.checkedAt)} : les jours révolus coïncident
        (commandes, chiffre d&apos;affaires, unités).{enCours}
      </p>
    );
  }
  return (
    <p css={styles.note} role="status" data-rapprochement="ecart">
      ⚠️ Écart avec PostgreSQL :{" "}
      {r.mismatches
        .map(
          (e) =>
            `${e.day} — flux ${formatNombre(e.orders)} commande(s) / ${formatPriceCents(e.revenueCents)}, base ${formatNombre(e.postgresOrders)} / ${formatPriceCents(e.postgresRevenueCents)}`,
        )
        .join(" ; ")}
      . Un paiement vu sur Kafka sans ligne dans <code>payments.payments</code>, ou un socle batch
      périmé (<code>python market.py lake-run</code>).{enCours}
    </p>
  );
}
