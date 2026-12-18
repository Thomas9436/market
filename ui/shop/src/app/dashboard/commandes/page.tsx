"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Chip } from "@/design-system";
import { DataTable, EtatRessource, OrderJourney, Panel, StatusBadge } from "@/features/dashboard";
import type { Niveau } from "@/features/dashboard";
import { useRessource } from "@/hooks/useRessource";
import type {
  OrderDetailRow,
  OrderJourney as Parcours,
  OrderPage,
  OrderStatus,
} from "@/services/dashboard.types";
import { formatDateHeure, formatNombre } from "@/utils/dashboard";
import { LIBELLE_COURT } from "@/utils/orderStatus";
import { formatPriceCents } from "@/utils/price";
import { lienTrace } from "@/utils/grafana";
import * as styles from "./page.styles";

/** Les huit statuts de la saga, dans l'ordre où une commande les traverse. */
const STATUTS: OrderStatus[] = [
  "PENDING",
  "STOCK_RESERVED",
  "PAID",
  "PAYMENT_FAILED",
  "IN_PREPARATION",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
];

/** Un statut n'est pas une « gravité » : seuls les deux échecs sont en rouge. */
const NIVEAUX: Record<OrderStatus, Niveau> = {
  PENDING: "inconnu",
  STOCK_RESERVED: "inconnu",
  PAID: "ok",
  PAYMENT_FAILED: "critique",
  IN_PREPARATION: "ok",
  SHIPPED: "ok",
  DELIVERED: "ok",
  CANCELLED: "alerte",
};

const PAR_PAGE = 20;

/**
 * Le parcours d'UNE commande : la saga lue dans l'API Commandes, puis ce que
 * Kafka et le Lakehouse en ont fait (`GET /v1/dashboard/order-journey`).
 * Relu toutes les 15 s : une commande passée pendant la démonstration voit ses
 * étapes se cocher l'une après l'autre.
 */
function ParcoursCommande({ orderRef }: { orderRef: string }): React.JSX.Element {
  const commande = useRessource<OrderDetailRow>(`/api/dashboard/commandes/${orderRef}`, {
    rafraichirToutesLesMs: 15_000,
  });
  const parcours = useRessource<Parcours>(
    `/api/dashboard/order-journey?orderRef=${encodeURIComponent(orderRef)}`,
    { rafraichirToutesLesMs: 15_000 },
  );
  // On attend les DEUX réponses : sans le Lakehouse, les étapes Kafka et
  // Spark s'afficheraient « en attente », ce qui serait faux.
  if (!commande.donnees) return <EtatRessource {...commande} />;
  if (!parcours.donnees) return <EtatRessource {...parcours} />;
  return <OrderJourney commande={commande.donnees} parcours={parcours.donnees} lienTrace={lienTrace} />;
}

/**
 * Onglet 2 — Commandes.
 *
 * Seul onglet qui n'interroge **pas** le Lakehouse : les commandes récentes
 * doivent être les vraies lignes de `orders.orders`, pas une photo batch. Le
 * BFF appelle donc `GET /v1/orders` de l'API Commandes, avec le jeton de
 * l'utilisateur — et c'est elle qui rend le 403 si le rôle n'y a pas droit
 * (`catalog_manager`, par exemple, n'a pas cet onglet).
 *
 * La pagination est celle du contrat (`limit`/`offset`), pas un découpage fait
 * ici : afficher 120 000 commandes dans le navigateur pour en montrer vingt
 * serait absurde.
 */
export default function CommandesPage(): React.JSX.Element {
  const [statut, setStatut] = useState<OrderStatus | undefined>(undefined);
  const [page, setPage] = useState(0);
  const [suivie, setSuivie] = useState<string | undefined>(undefined);
  // Le panneau du parcours est sous un tableau de 20 lignes : sans ce
  // défilement, un clic sur une référence ne montrerait rien à l'écran.
  const parcoursRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (suivie) parcoursRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [suivie]);

  const url = useMemo(() => {
    const parametres = new URLSearchParams({
      limit: String(PAR_PAGE),
      offset: String(page * PAR_PAGE),
    });
    if (statut) parametres.set("status", statut);
    return `/api/dashboard/orders?${parametres.toString()}`;
  }, [statut, page]);

  const commandes = useRessource<OrderPage>(url);
  const donnees = commandes.donnees;
  const dernierePage = donnees ? (page + 1) * PAR_PAGE >= donnees.total : true;

  const filtrer = (valeur?: OrderStatus): void => {
    setStatut(valeur);
    // Changer de filtre remet à la première page : rester à l'offset 60 d'un
    // filtre qui ne compte que 12 lignes afficherait un tableau vide.
    setPage(0);
  };

  return (
    <div css={styles.colonnes}>
      <Panel
        titre="Commandes récentes"
        source="API Commandes — GET /v1/orders (PostgreSQL orders.orders, vue v_recent_orders). Aucun agrégat, aucune copie."
        actions={
          donnees ? (
            <StatusBadge niveau="ok">{`${formatNombre(donnees.total)} commande(s)`}</StatusBadge>
          ) : undefined
        }
      >
        <div css={styles.filtres}>
          <Chip selected={statut === undefined} onClick={() => filtrer(undefined)}>
            Tous
          </Chip>
          {STATUTS.map((valeur) => (
            <Chip key={valeur} selected={statut === valeur} onClick={() => filtrer(valeur)}>
              {LIBELLE_COURT[valeur]}
            </Chip>
          ))}
        </div>

        {donnees ? (
          <>
            <DataTable
              legende="Commandes récentes"
              vide="Aucune commande pour ce filtre."
              cle={(ligne) => ligne.orderRef}
              lignes={donnees.items}
              colonnes={[
                {
                  titre: "Référence",
                  cellule: (ligne) => (
                    <button
                      type="button"
                      css={styles.reference}
                      aria-pressed={suivie === ligne.orderRef}
                      title="Suivre cette commande à travers la plateforme"
                      onClick={() => setSuivie(ligne.orderRef)}
                    >
                      {ligne.orderRef}
                    </button>
                  ),
                },
                {
                  titre: "Client",
                  // `customerDisplay` est déjà abrégé par l'API (« Léa M. ») :
                  // l'écran ne reçoit ni l'email ni le nom complet.
                  cellule: (ligne) => ligne.customerDisplay ?? ligne.customerRef,
                },
                {
                  titre: "Statut",
                  cellule: (ligne) => (
                    <StatusBadge niveau={NIVEAUX[ligne.status]} code={ligne.status}>
                      {LIBELLE_COURT[ligne.status]}
                    </StatusBadge>
                  ),
                },
                {
                  titre: "Canal",
                  cellule: (ligne) => <span css={styles.canal}>{ligne.channel.toLowerCase()}</span>,
                },
                { titre: "Lignes", nombre: true, cellule: (ligne) => ligne.itemCount },
                {
                  titre: "Montant",
                  nombre: true,
                  cellule: (ligne) => formatPriceCents(ligne.totalCents),
                },
                { titre: "Région", cellule: (ligne) => ligne.shippingRegion ?? "—" },
                { titre: "Créée le", cellule: (ligne) => formatDateHeure(ligne.createdAt) },
              ]}
            />

            <div css={styles.pagination}>
              <Button variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Précédentes
              </Button>
              <span>
                {formatNombre(donnees.offset + 1)}–
                {formatNombre(Math.min(donnees.offset + donnees.limit, donnees.total))} sur{" "}
                {formatNombre(donnees.total)}
              </span>
              <Button variant="ghost" disabled={dernierePage} onClick={() => setPage(page + 1)}>
                Suivantes
              </Button>
            </div>

            <p css={styles.note}>
              Les statuts suivent la saga : <code>PENDING</code> →{" "}
              <code>STOCK_RESERVED</code> → <code>PAID</code>, ou{" "}
              <code>PAYMENT_FAILED</code> si le paiement est refusé (au-dessus de 200 €), le
              stock réservé étant alors rendu par la compensation. Les transitions sont
              imposées en base par un trigger : une commande livrée ne peut pas redevenir en
              attente.
            </p>
          </>
        ) : (
          <EtatRessource {...commandes} />
        )}
      </Panel>

      <div ref={parcoursRef}>
        <Panel
          titre={suivie ? `Le parcours de ${suivie}` : "Suivre une commande à travers la plateforme"}
          source="API Commandes (GET /v1/orders/{ref}) puis Lakehouse : raw/order-events, staging/orders-live, staging/orders-paid-live (GET /v1/dashboard/order-journey)"
        >
          {suivie ? (
            <ParcoursCommande orderRef={suivie} />
          ) : (
            <p css={styles.note}>
              Cliquer sur une référence pour la suivre : saga dans PostgreSQL, événement relayé par
              l&apos;outbox vers Kafka, ingestion par Spark, puis registres d&apos;où sont recalculés les
              chiffres du jour.
            </p>
          )}
        </Panel>
      </div>
    </div>
  );
}
