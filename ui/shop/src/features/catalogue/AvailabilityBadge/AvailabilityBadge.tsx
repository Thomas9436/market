"use client";

import { useTheme } from "@mui/material/styles";
import { Skeleton } from "@/design-system";
import * as styles from "./AvailabilityBadge.styles";
import type { AvailabilityBadgeProps } from "./AvailabilityBadge.types";

/**
 * Disponibilité du produit. La donnée vient de l'API Stock à travers la
 * gateway — ce n'est pas un badge décoratif.
 *
 * `unknown` (Stock injoignable) n'affiche RIEN : mieux vaut taire une
 * information qu'annoncer « en stock » sans le savoir.
 */
export function AvailabilityBadge({
  availability,
  loading = false,
}: AvailabilityBadgeProps): React.JSX.Element | null {
  const theme = useTheme();

  if (loading) return <Skeleton width="14ch" />;
  if (availability.level === "unknown") return null;

  const { level, available } = availability;
  const apparence =
    level === "in-stock" ? styles.inStock : level === "low" ? styles.low : styles.outOfStock;
  const couleur =
    level === "in-stock"
      ? theme.palette.success.main
      : level === "low"
        ? theme.palette.warning.main
        : theme.palette.text.secondary;

  const libelle =
    level === "out-of-stock"
      ? "Épuisé"
      : level === "low"
        ? available !== null
          ? `Dernières pièces — ${available} disponibles`
          : "Dernières pièces"
        : "En stock, expédition rapide";

  return (
    <p css={[styles.root, apparence]}>
      <span css={styles.dot(couleur)} aria-hidden />
      {libelle}
    </p>
  );
}
