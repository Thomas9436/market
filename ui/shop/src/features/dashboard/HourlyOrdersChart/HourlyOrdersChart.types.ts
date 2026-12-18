import type { HourlyOrderCount } from "@/services/dashboard.types";

export interface HourlyOrdersChartProps {
  heures: HourlyOrderCount[];
  /** Fuseau annoncé par l'API : il est AFFICHÉ, pas supposé. */
  timezone: string;
}
