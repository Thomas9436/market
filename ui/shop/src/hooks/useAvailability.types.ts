import type { Availability } from "@/services/stock.types";

export interface UseAvailabilityResult {
  availability: Availability;
  loading: boolean;
}
