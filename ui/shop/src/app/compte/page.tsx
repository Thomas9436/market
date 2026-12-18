"use client";

import NextLink from "next/link";
import { Button, Chip, Skeleton } from "@/design-system";
import { OrderTimeline } from "@/features/commande/OrderTimeline";
import { useMyOrders } from "@/hooks/useMyOrders";
import { useSession } from "@/hooks/useSession";
import { LIBELLE_STATUT, estEnCours, tonStatut } from "@/utils/orderStatus";
import { formatPriceCents } from "@/utils/price";
import * as styles from "./page.styles";

const LIBELLE_ONGLET: Record<string, string> = {
  overview: "Vue d'ensemble",
  orders: "Commandes",
  catalog: "Catalogue",
  logistics: "Logistique",
  observability: "Observabilité",
};

function initialesDe(nom: string): string {
  const mots = nom.split(/[\s@._-]+/).filter(Boolean);
  return (mots.slice(0, 2).map((m) => m[0]).join("") || "?").toUpperCase();
}

function dateLisible(iso: string): string {
  const quand = new Date(iso);
  if (Number.isNaN(quand.getTime())) return iso;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(quand);
}

/**
 * Mon compte : qui je suis, ce à quoi j'ai droit, et où en sont mes commandes.
 *
 * La liste vient de `GET /api/orders`, filtrée **par le serveur** sur le
 * courriel de la session (ADR-015) : elle suit donc le compte d'un appareil à
 * l'autre, là où le cookie du navigateur ne suivait pas. Le navigateur ne
 * choisit pas de qui il lit les commandes.
 */
export default function ComptePage(): React.JSX.Element {
  const { moi, pret, connecte, onglets } = useSession();
  const { commandes, chargement, nonConnecte } = useMyOrders();

  if (pret && !connecte) {
    return (
      <main css={styles.main} id="contenu">
        <h1 css={styles.titre}>Votre compte</h1>
        <div css={styles.vide}>
          <p css={styles.note}>
            Connectez-vous pour retrouver vos commandes et leur suivi.
          </p>
          <Button component={NextLink} href="/connexion?suite=/compte">
            Se connecter
          </Button>
        </div>
      </main>
    );
  }

  const nom = moi?.fullName ?? moi?.email ?? "";
  const enCours = commandes.filter((c) => estEnCours(c.status));
  const dernieresEnCours = enCours[0];

  return (
    <main css={styles.main} id="contenu">
      <h1 css={styles.titre}>Votre compte</h1>
      <p css={styles.sousTitre}>
        Vos informations viennent d&apos;<code>auth-service</code>, vos commandes de l&apos;API
        Commandes : rien n&apos;est stocké dans cette page.
      </p>

      <div css={styles.layout}>
        <aside css={styles.carte} aria-label="Mes informations">
          <div css={styles.identite}>
            <span css={styles.initiales} aria-hidden>
              {nom ? initialesDe(nom) : "?"}
            </span>
            <div>
              {/* Le squelette remplace le <p> : il rend un <div>, qu'un
                  paragraphe n'a pas le droit de contenir. */}
              {nom ? <p css={styles.nom}>{nom}</p> : <Skeleton width="8rem" />}
              <p css={styles.email}>{moi?.email}</p>
            </div>
          </div>

          <div css={styles.bloc}>
            <p css={styles.etiquette}>Rôles</p>
            <ul css={styles.puces}>
              {(moi?.roles ?? []).map((role) => (
                <li key={role}>
                  <Chip>{role}</Chip>
                </li>
              ))}
            </ul>
            <p css={styles.note}>
              Les rôles sont attribués par <code>auth-service</code> et vérifiés par chaque service
              à chaque appel : les masquer ici ne donnerait ni n&apos;enlèverait aucun droit.
            </p>
          </div>

          {onglets.length > 0 ? (
            <div css={styles.bloc}>
              <p css={styles.etiquette}>Dashboard</p>
              <ul css={styles.puces}>
                {onglets.map((onglet) => (
                  <li key={onglet}>
                    <Chip>{LIBELLE_ONGLET[onglet] ?? onglet}</Chip>
                  </li>
                ))}
              </ul>
              <Button component={NextLink} href="/dashboard" variant="secondary">
                Ouvrir le dashboard
              </Button>
            </div>
          ) : null}
        </aside>

        <section css={styles.section} aria-label="Mes commandes">
          {dernieresEnCours ? (
            <div css={styles.enCours}>
              <div css={styles.enCoursEntete}>
                <h2 css={styles.reference}>Commande en cours · {dernieresEnCours.orderRef}</h2>
                <span css={styles.statut(tonStatut(dernieresEnCours.status))}>
                  {LIBELLE_STATUT[dernieresEnCours.status]}
                </span>
              </div>
              <OrderTimeline
                status={dernieresEnCours.status}
                createdAt={dernieresEnCours.createdAt}
              />
              <Button component={NextLink} href={`/commande/${dernieresEnCours.orderRef}`}>
                Voir le détail
              </Button>
            </div>
          ) : null}

          <h2 css={styles.sectionTitre}>
            Mes commandes{commandes.length > 0 ? ` (${commandes.length})` : ""}
          </h2>

          {chargement ? (
            <div css={styles.liste} role="status" aria-busy="true">
              <Skeleton width="100%" />
              <Skeleton width="100%" />
              <Skeleton width="60%" />
            </div>
          ) : null}

          {!chargement && !nonConnecte && commandes.length === 0 ? (
            <div css={styles.vide}>
              <p css={styles.note}>Vous n&apos;avez pas encore passé de commande.</p>
              <Button component={NextLink} href="/">
                Parcourir le catalogue
              </Button>
            </div>
          ) : null}

          <ul css={styles.liste}>
            {commandes.map((commande) => (
              <li key={commande.orderRef}>
                <NextLink href={`/commande/${commande.orderRef}`} css={styles.ligne}>
                  <span>
                    <span css={styles.ligneRef}>{commande.orderRef}</span>
                    <br />
                    <span css={styles.ligneDate}>{dateLisible(commande.createdAt)}</span>
                  </span>
                  <span css={styles.statut(tonStatut(commande.status))}>
                    {LIBELLE_STATUT[commande.status]}
                  </span>
                  <span css={styles.ligneDate}>
                    {commande.itemCount} article{commande.itemCount > 1 ? "s" : ""}
                  </span>
                  <span css={styles.ligneTotal}>{formatPriceCents(commande.totalCents)}</span>
                </NextLink>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
