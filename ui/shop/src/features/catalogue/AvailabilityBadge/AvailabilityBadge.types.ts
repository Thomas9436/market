import type { Availability } from "@/services/stock.types";

export interface AvailabilityBadgeProps {
  availability: Availability;
  loading?: boolean;
}
