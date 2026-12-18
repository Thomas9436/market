import { LIBELLE_COURT } from "@/utils/orderStatus";
import { formatHeure } from "@/utils/dashboard";
import { StatusBadge } from "../StatusBadge";
import * as styles from "./OrderJourney.styles";
import type { OrderJourneyProps } from "./OrderJourney.types";

/**
 * Sans événement au lac, une commande récente attend d'être lue par Spark (flux
 * coupé ou en rattrapage : compter 7 min après une coupure) ; une ancienne
 * vient du générateur et n'est jamais passée par Kafka.
 */
const ATTENTE_MAX_MS = 30 * 60_000;

type Etat = "fait" | "attente" | "absent";

/** Écart lisible entre deux instants (« 0,4 s », « 12 s », « 3 min »). */
export function ecart(depuis: string | null | undefined, jusqua: string | null | undefined): string {
  if (!depuis || !jusqua) return "—";
  const ms = new Date(jusqua).getTime() - new Date(depuis).getTime();
  if (!Number.isFinite(ms)) return "—";
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s`;
  if (s < 120) return `${Math.round(s)} s`;
  return `${Math.round(s / 60)} min`;
}

/** Une saga qui finit en échec n'est pas « verte » : même code couleur que la liste. */
function niveauSaga(status: string): "ok" | "alerte" | "critique" | "inconnu" {
  if (status === "PAYMENT_FAILED") return "critique";
  if (status === "CANCELLED") return "alerte";
  if (status === "PENDING" || status === "STOCK_RESERVED") return "inconnu";
  return "ok";
}

const BADGE: Record<Etat, { niveau: "ok" | "alerte" | "inconnu"; texte: string }> = {
  fait: { niveau: "ok", texte: "fait" },
  attente: { niveau: "alerte", texte: "en attente" },
  absent: { niveau: "inconnu", texte: "sans objet" },
};

/**
 * Le chemin d'UNE commande à travers la plateforme, en quatre étapes :
 * la saga dans PostgreSQL, la publication sur Kafka (outbox), l'ingestion
 * par Spark dans `raw`, puis les registres dédoublonnés d'où sont recalculés
 * les chiffres du jour. Chaque étape donne la preuve qu'elle a eu lieu
 * (horodatage, partition et offset Kafka, `event_id`) et le délai depuis la
 * précédente.
 */
export function OrderJourney({ commande, parcours, lienTrace }: OrderJourneyProps): React.JSX.Element {
  const evenements = parcours?.events ?? [];
  const creation = evenements.find((e) => e.eventType === "order_created");
  const paiement = evenements.find((e) => e.eventType === "order_paid" || e.eventType === "payment_refused");
  const historique = commande?.statusHistory ?? [];
  const debut = historique[0]?.changedAt ?? commande?.createdAt;
  const finSaga = historique[historique.length - 1]?.changedAt;
  const sansEvenement = parcours !== undefined && evenements.length === 0;
  const recente =
    parcours !== undefined &&
    commande !== undefined &&
    new Date(parcours.checkedAt).getTime() - new Date(commande.createdAt).getTime() < ATTENTE_MAX_MS;
  const jamaisPublie = sansEvenement && !recente;

  const etatKafka: Etat = creation ? "fait" : jamaisPublie ? "absent" : "attente";
  const etatRegistres: Etat = parcours?.registries.created.present
    ? "fait"
    : jamaisPublie
      ? "absent"
      : "attente";

  return (
    <>
      <ol css={styles.etapes} aria-label="Parcours de la commande">
        <li css={styles.etape(commande ? "fait" : "attente")}>
          <span css={styles.titre}>
            1. Saga · PostgreSQL
            <StatusBadge niveau={commande ? niveauSaga(commande.status) : "inconnu"}>
              {commande ? LIBELLE_COURT[commande.status] : "…"}
            </StatusBadge>
          </span>
          {historique.map((t) => (
            <span key={`${t.toStatus}-${t.changedAt}`} css={styles.ligne}>
              {LIBELLE_COURT[t.toStatus]}
              <b>{formatHeure(t.changedAt)}</b>
            </span>
          ))}
          {commande ? (
            <span css={styles.ligne}>
              saga complète en <b>{ecart(debut, finSaga)}</b>
            </span>
          ) : null}
        </li>

        <li css={styles.etape(etatKafka)}>
          <span css={styles.titre}>
            2. Outbox → Kafka
            <StatusBadge niveau={BADGE[etatKafka].niveau}>{BADGE[etatKafka].texte}</StatusBadge>
          </span>
          {evenements.map((e) => (
            <span key={e.eventId} css={styles.ligne}>
              {e.eventType}
              <b>
                p{e.kafkaPartition} · offset {e.kafkaOffset}
              </b>
            </span>
          ))}
          {creation ? (
            <span css={styles.ligne}>
              délai outbox → Kafka <b>{ecart(creation.occurredAt, creation.kafkaTimestamp)}</b>
            </span>
          ) : jamaisPublie ? (
            <span css={styles.ligne}>
              Commande du jeu de données : écrite par le générateur, jamais passée par Kafka. Seul le
              batch la connaît.
            </span>
          ) : sansEvenement ? (
            <span css={styles.ligne}>
              Pas encore lue par Spark : si le flux est arrêté, il la reprendra à son checkpoint.
            </span>
          ) : null}
        </li>

        <li css={styles.etape(creation ? "fait" : jamaisPublie ? "absent" : "attente")}>
          <span css={styles.titre}>
            3. Spark → raw
            <StatusBadge niveau={BADGE[etatKafka].niveau}>{BADGE[etatKafka].texte}</StatusBadge>
          </span>
          {creation ? (
            <>
              <span css={styles.ligne}>
                délai Kafka → Spark <b>{ecart(creation.kafkaTimestamp, creation.ingestedAt)}</b>
              </span>
              <span css={styles.ligne}>
                doublons gardés en raw <b>{parcours?.duplicatesKept ?? 0}</b>
              </span>
              <span css={styles.technique}>raw/order-events · event_id {creation.eventId}</span>
            </>
          ) : null}
        </li>

        <li css={styles.etape(etatRegistres)}>
          <span css={styles.titre}>
            4. Registres → écrans
            <StatusBadge niveau={BADGE[etatRegistres].niveau}>{BADGE[etatRegistres].texte}</StatusBadge>
          </span>
          {parcours && !jamaisPublie ? (
            <>
              <span css={styles.ligne}>
                commandes par heure
                <b>{parcours.registries.created.present ? "comptée" : "pas encore"}</b>
              </span>
              <span css={styles.ligne}>
                chiffres du jour (payée)
                <b>
                  {parcours.registries.paid.present
                    ? "comptée"
                    : paiement?.eventType === "payment_refused" || commande?.status === "PAYMENT_FAILED"
                      ? "non : refusée"
                      : "pas encore"}
                </b>
              </span>
              <span css={styles.technique}>staging/orders-live · staging/orders-paid-live</span>
            </>
          ) : null}
        </li>
      </ol>

      <p css={styles.pied}>
        {parcours?.traceId && lienTrace ? (
          <a href={lienTrace(parcours.traceId)} target="_blank" rel="noreferrer">
            Ouvrir la trace dans Grafana (Tempo) ↗
          </a>
        ) : null}
        <span>
          Une ligne par message reçu, dédoublonné sur <code>event_id</code> comme le fait Spark ;
          relu toutes les 15 s.
        </span>
      </p>
    </>
  );
}
