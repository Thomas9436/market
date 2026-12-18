"use client";

import * as styles from "./Chip.styles";
import type { ChipProps } from "./Chip.types";

/** Puce de filtre. `aria-pressed` : c'est un interrupteur, pas un lien. */
export function Chip({ children, selected = false, count, onClick }: ChipProps): React.JSX.Element {
  return (
    <button
      type="button"
      css={[styles.root, selected && styles.selected]}
      aria-pressed={selected}
      onClick={onClick}
    >
      <span>{children}</span>
      {count !== undefined ? <span css={styles.count}>{count}</span> : null}
    </button>
  );
}
