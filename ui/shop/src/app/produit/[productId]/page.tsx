"use client";

import NextLink from "next/link";
import { useParams } from "next/navigation";
import { Button, Skeleton } from "@/design-system";
import { ProductDetail } from "@/features/catalogue/ProductDetail";
import { useAvailability } from "@/hooks/useAvailability";
import { useProduct } from "@/hooks/useProduct";
import * as styles from "./page.styles";

export default function FicheProduitPage(): React.JSX.Element {
  const params = useParams<{ productId: string }>();
  const productId = Number(params.productId);

  const { product, loading, notFound, error } = useProduct(productId);
  // Appel séparé : le prix s'affiche sans attendre le service Stock.
  const { availability, loading: dispoLoading } = useAvailability(productId);

  return (
    <main css={styles.main} id="contenu">
      <nav css={styles.breadcrumb} aria-label="Fil d'Ariane">
        <NextLink href="/">Catalogue</NextLink>
        <span aria-hidden>/</span>
        <span>{product ? product.category : "Produit"}</span>
      </nav>

      {loading ? (
        <div css={styles.skeletonLayout} role="status" aria-busy="true" aria-label="Chargement de la fiche produit">
          <Skeleton variant="block" />
          <div css={styles.skeletonColumn}>
            <Skeleton width="30%" />
            <Skeleton width="80%" />
            <Skeleton width="45%" />
            <Skeleton width="60%" />
            <Skeleton width="100%" />
          </div>
        </div>
      ) : null}

      {notFound ? (
        <div css={styles.state} role="status">
          <h1 css={styles.stateTitle}>Ce produit n'est plus en vente</h1>
          <p css={styles.stateText}>
            Il a peut-être été archivé. Le reste du catalogue est toujours là.
          </p>
          <Button component={NextLink} href="/">
            Revenir au catalogue
          </Button>
        </div>
      ) : null}

      {error ? (
        <div css={styles.state} role="alert">
          <h1 css={styles.stateTitle}>Fiche momentanément indisponible</h1>
          <p css={styles.stateText}>{error}</p>
          <Button variant="secondary" component={NextLink} href="/">
            Revenir au catalogue
          </Button>
        </div>
      ) : null}

      {product ? (
        <ProductDetail
          product={product}
          availability={availability}
          availabilityLoading={dispoLoading}
        />
      ) : null}
    </main>
  );
}
