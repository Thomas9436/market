import { createHash } from "node:crypto";
import type { CreateOrderDto } from "../dto/order.dto.js";

// Hash STABLE du corps : l'ordre des clés JSON ne doit pas changer le résultat,
// sinon deux requêtes identiques seraient vues comme différentes (422 à tort).
export function requestHash(body: CreateOrderDto): string {
  const canonical = JSON.stringify({
    // Les deux désignations entrent dans le hash : la même clé réutilisée pour
    // un autre client est un conflit (422), pas un rejeu.
    customerRef: body.customerRef ?? null,
    customerEmail: body.customerEmail ?? null,
    channel: body.channel ?? "WEB",
    shippingCity: body.shippingCity ?? null,
    shippingRegion: body.shippingRegion ?? null,
    items: [...body.items]
      .map((i) => ({ productId: i.productId, quantity: i.quantity }))
      .sort((a, b) => a.productId - b.productId),
  });
  return createHash("sha256").update(canonical).digest("hex");
}
