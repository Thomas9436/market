"use client";

import { Chip } from "@/design-system";
import * as styles from "./CategoryFilter.styles";
import type { CategoryFilterProps } from "./CategoryFilter.types";

/**
 * Filtre par rubrique. UI pure : la rubrique active et le changement sont
 * pilotés par la page, pour que l'état reste à un seul endroit.
 *
 * Rendu dans un `group` nommé : un lecteur d'écran annonce « Filtrer par
 * rubrique » avant d'énumérer les puces, au lieu de lâcher huit boutons sans
 * contexte.
 */
export function CategoryFilter({
  categories,
  value,
  onChange,
}: CategoryFilterProps): React.JSX.Element | null {
  if (categories.length === 0) return null;

  return (
    <div css={styles.root} role="group" aria-label="Filtrer par rubrique">
      <Chip selected={value === undefined} onClick={() => onChange(undefined)}>
        Tout
      </Chip>
      {categories.map((rubrique) => (
        <Chip
          key={rubrique.category}
          selected={value === rubrique.category}
          count={rubrique.total}
          onClick={() =>
            // Recliquer la rubrique active la retire : plus rapide que viser « Tout ».
            onChange(value === rubrique.category ? undefined : rubrique.category)
          }
        >
          {rubrique.category}
        </Chip>
      ))}
    </div>
  );
}
