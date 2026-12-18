/**
 * Les montants circulent en CENTIMES entiers dans tout le projet (règle des
 * deux bases). Le formatage est le SEUL endroit où l'on divise par 100, et il
 * n'arrondit rien : 1995 -> « 19,95 € ».
 */
export function formatPriceCents(priceCents: number, currency = "EUR"): string {
  if (!Number.isFinite(priceCents)) return "—";
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency,
  }).format(priceCents / 100);
}
