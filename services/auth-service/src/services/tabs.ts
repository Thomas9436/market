import type { DashboardTab } from "../dto/auth.dto.js";
import type { RoleName } from "../entities/auth.entity.js";

// Onglets visibles par rôle. Calculé par le serveur : l'interface n'a pas
// autorité, chaque appel d'API revérifie les droits de son côté.
const TABS_BY_ROLE: Record<RoleName, DashboardTab[]> = {
  admin: ["overview", "orders", "catalog", "logistics", "observability"],
  catalog_manager: ["overview", "catalog"],
  analyst: ["overview", "orders", "catalog", "logistics"],
  logistics: ["overview", "orders", "catalog", "logistics"],
  service_account: [],
};

const ORDER: DashboardTab[] = ["overview", "orders", "catalog", "logistics", "observability"];

export function allowedTabs(roles: readonly RoleName[]): DashboardTab[] {
  const union = new Set<DashboardTab>();
  for (const role of roles) for (const tab of TABS_BY_ROLE[role] ?? []) union.add(tab);
  return ORDER.filter((tab) => union.has(tab));
}
