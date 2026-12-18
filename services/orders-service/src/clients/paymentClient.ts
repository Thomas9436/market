import { env } from "../config/env.js";
import { DependencyUnavailableError } from "../exceptions/errors.js";
import { ServiceClient } from "./httpClient.js";
import { serviceToken } from "./authClient.js";

export interface PaymentResult {
  paymentId: string;
  status: "AUTHORIZED" | "REFUSED" | "PENDING" | "REFUNDED";
  failureReason: string | null;
}

let client: ServiceClient | undefined;

function getClient(): ServiceClient {
  client ??= new ServiceClient("payment-service", env().PAYMENT_SERVICE_URL);
  return client;
}

export function resetPaymentClient(): void {
  client = undefined;
}

export function paymentCircuitState(): string {
  return getClient().state;
}

// La clé d'idempotence est DÉRIVÉE de la commande : rejouer la même commande
// (après un timeout, par exemple) ne débite jamais deux fois.
export function paymentIdempotencyKey(orderId: number): string {
  return `order-${orderId}-payment`;
}

export async function charge(params: {
  orderId: number;
  amountCents: number;
  method?: "CARD" | "PAYPAL" | "APPLE_PAY" | "GIFT_CARD";
}): Promise<PaymentResult> {
  const token = await serviceToken();
  const res = await getClient().call<PaymentResult>({
    method: "POST",
    path: "/v1/payments",
    idempotent: true,
    headers: {
      authorization: `Bearer ${token}`,
      "idempotency-key": paymentIdempotencyKey(params.orderId),
    },
    body: {
      orderId: params.orderId,
      amountCents: params.amountCents,
      method: params.method ?? "CARD",
    },
  });

  if ((res.status !== 200 && res.status !== 201) || !res.body?.status) {
    throw new DependencyUnavailableError("payment-service", `Paiement injoignable (${res.status}).`, {
      circuitState: getClient().state,
    });
  }
  return res.body;
}
