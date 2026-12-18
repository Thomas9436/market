import type { CategoryCount } from "@/services/catalog.types";

export interface CategoryFilterProps {
  categories: CategoryCount[];
  /** Rubrique active, `undefined` = « Tout ». */
  value?: string;
  onChange: (category?: string) => void;
}
