"use client";

import NextLink from "next/link";
import { useParams } from "next/navigation";
import { Button, Skeleton } from "@/design-system";
import { OrderReceipt } from "@/features/commande/OrderReceipt";
import { useOrder } from "@/hooks/useOrder";
import * as styles from "./page.styles";

export default function SuiviCommandePage(): React.JSX.Element {
  const params = useParams<{ orderRef: string }>();
  const orderRef = String(params.orderRef ?? "").toUpperCase();
  const { order, loading, forbidden, notFound, error } = useOrder(orderRef);

  return (
    <main css={styles.main} id="contenu">
      {loading ? (
        <div
          css={styles.squelette}
          role="status"
          aria-busy="true"
          aria-label="Chargement de la commande"
        >
          <Skeleton width="40%" />
          <Skeleton width="20%" />
          <Skeleton width="90%" />
          <Skeleton width="70%" />
        </div>
      ) : null}

      {order ? <OrderReceipt order={order} /> : null}

      {forbidden ? (
        <div css={styles.state} role="status">
          <h1 css={styles.stateTitle}>Cette commande ne vous est pas accessible</h1>
          <p css={styles.stateText}>
            Le suivi est ouvert aux commandes de votre compte et à celles passées
            depuis ce navigateur. C&apos;est ce qui empêche quelqu&apos;un de lire les
            commandes des autres en devinant une référence. Si cette commande est la
            vôtre, connectez-vous : elle apparaîtra dans{" "}
            <NextLink href="/compte">votre compte</NextLink>.
          </p>
        </div>
      ) : null}

      {notFound ? (
        <div css={styles.state} role="status">
          <h1 css={styles.stateTitle}>Commande introuvable</h1>
          <p css={styles.stateText}>
            Aucune commande ne porte la référence {orderRef}.
          </p>
        </div>
      ) : null}

      {error ? (
        <div css={styles.state} role="alert">
          <h1 css={styles.stateTitle}>Suivi momentanément indisponible</h1>
          <p css={styles.stateText}>{error}</p>
        </div>
      ) : null}

      {!loading ? (
        <div css={styles.actions}>
          <Button variant="secondary" component={NextLink} href="/">
            Revenir au catalogue
          </Button>
        </div>
      ) : null}
    </main>
  );
}
