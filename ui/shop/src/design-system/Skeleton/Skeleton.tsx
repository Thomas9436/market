"use client";

import * as styles from "./Skeleton.styles";
import type { SkeletonProps } from "./Skeleton.types";

/**
 * Forme d'attente. `aria-hidden` : c'est le conteneur de la liste qui annonce
 * « chargement » une seule fois (role="status"), pas chacune des 12 formes.
 */
export function Skeleton({ variant = "text", width }: SkeletonProps): React.JSX.Element {
  return (
    <div
      aria-hidden
      data-testid="skeleton"
      css={[styles.base(width), variant === "block" ? styles.block : styles.text]}
    />
  );
}
