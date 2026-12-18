import type { ReactNode } from "react";
import type { Me } from "@/services/auth.types";

export interface DashboardShellProps {
  /** Profil lu **côté serveur** par le layout, jamais déduit dans le navigateur. */
  moi: Me;
  children: ReactNode;
}
