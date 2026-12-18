import type { Product } from "@/services/catalog.types";
import type { Availability } from "@/services/stock.types";

export interface ProductDetailProps {
  product: Product;
  availability: Availability;
  availabilityLoading?: boolean;
}
