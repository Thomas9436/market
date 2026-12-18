"use client";

import * as styles from "./Stars.styles";
import type { StarsProps } from "./Stars.types";

const ETOILES = "★★★★★";

export function Stars({ value, count }: StarsProps): React.JSX.Element {
  const borne = Math.min(Math.max(value, 0), 5);
  const ratio = borne / 5;

  return (
    <span css={styles.root}>
      {/* Une SEULE annonce lisible pour le lecteur d'écran : les étoiles
          décoratives sont masquées, le texte porte l'information. */}
      <span css={styles.track} aria-hidden>
        <span css={styles.empty}>{ETOILES}</span>
        <span css={styles.filled(ratio)}>{ETOILES}</span>
      </span>
      <span css={styles.count}>
        {borne.toFixed(1)}
        {count !== undefined ? ` (${count})` : ""}
      </span>
      <span css={styles.srOnly}>
        Note {borne.toFixed(1)} sur 5{count !== undefined ? `, ${count} avis` : ""}
      </span>
    </span>
  );
}
