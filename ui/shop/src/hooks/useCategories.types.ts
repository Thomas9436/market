import type { CategoryCount } from "@/services/catalog.types";

export interface UseCategoriesResult {
  categories: CategoryCount[];
  loading: boolean;
}
