import type { TabName } from "@/services/auth.types";

export interface OngletDashboard {
  nom: TabName;
  libelle: string;
  href: string;
}

export interface DashboardNavProps {
  /** Onglets autorisés, **tels que le serveur les a calculés** (`allowedTabs`). */
  onglets: TabName[];
}
