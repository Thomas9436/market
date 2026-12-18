import { createHash } from "node:crypto";

// Score de risque DÉTERMINISTE : même commande + même montant = même score.
// Un score aléatoire rendrait les tests et les démonstrations irreproductibles.
export function riskScore(orderId: number, amountCents: number, method: string): number {
  const digest = createHash("sha256").update(`${orderId}:${amountCents}:${method}`).digest();
  const base = digest.readUInt16BE(0) / 0xffff; // 0..1
  // Le montant pèse dans le score : au-delà de 500 €, il monte nettement.
  const amountFactor = Math.min(amountCents / 50_000, 1);
  const score = 0.6 * base + 0.4 * amountFactor;
  return Math.round(score * 1000) / 1000;
}
