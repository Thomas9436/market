export interface Candidate {
  warehouseId: number;
  available: number;
}

export interface Allocation {
  warehouseId: number;
  quantity: number;
}

export interface AllocationResult {
  allocations: Allocation[];
  missing: number;
}

// Entrepôts de la région de livraison d'abord, puis les plus garnis, puis par
// identifiant croissant (ordre déterministe = pas d'interblocage sur les verrous).
export function allocate(
  candidates: readonly Candidate[],
  requested: number,
  preferredWarehouseIds: readonly number[] = [],
): AllocationResult {
  if (requested <= 0) return { allocations: [], missing: 0 };

  const preferred = new Set(preferredWarehouseIds);
  const ordered = [...candidates]
    .filter((c) => c.available > 0)
    .sort((a, b) => {
      const pa = preferred.has(a.warehouseId) ? 0 : 1;
      const pb = preferred.has(b.warehouseId) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (b.available !== a.available) return b.available - a.available;
      return a.warehouseId - b.warehouseId;
    });

  const allocations: Allocation[] = [];
  let remaining = requested;
  for (const c of ordered) {
    if (remaining === 0) break;
    const take = Math.min(c.available, remaining);
    allocations.push({ warehouseId: c.warehouseId, quantity: take });
    remaining -= take;
  }
  return { allocations, missing: remaining };
}
