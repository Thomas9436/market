import Fastify, { type FastifyInstance } from "fastify";

// Doubles HTTP de stock-service, payment-service et auth-service. Ils
// respectent les contrats de ces services (codes et corps), et permettent de
// provoquer des pannes à la demande — ce qu'on ne peut pas faire avec les vrais
// services dans un test. Le vrai bout-en-bout est dans ci/tests/e2e (étape 7).
export interface Doubles {
  url: string;
  close(): Promise<void>;
  calls: { path: string; body: unknown }[];
  // Pilotage depuis les tests.
  stock: { mode: "ok" | "insufficient" | "down"; warehouseId: number };
  payment: { mode: "authorize" | "refuse" | "down"; refusalReason: string };
}

export async function startDoubles(): Promise<Doubles> {
  const app: FastifyInstance = Fastify({ logger: false });

  const state: Doubles = {
    url: "",
    close: async () => app.close(),
    calls: [],
    stock: { mode: "ok", warehouseId: 1 },
    payment: { mode: "authorize", refusalReason: "amount_above_limit" },
  };

  app.addHook("onRequest", async (request) => {
    state.calls.push({ path: `${request.method} ${request.url}`, body: null });
  });

  app.post("/v1/auth/token", async () => ({
    tokenType: "Bearer",
    accessToken: "jeton-technique-de-test",
    expiresIn: 300,
    scopes: ["inventory:reserve", "inventory:release", "payments:charge", "catalog:read"],
  }));

  app.post<{ Body: { orderId: number; items: { productId: number; quantity: number }[] } }>(
    "/v1/inventory/reservations",
    async (request, reply) => {
      state.calls[state.calls.length - 1]!.body = request.body;
      if (state.stock.mode === "down") {
        return reply.code(503).type("application/problem+json").send({
          type: "https://market.local/problems/service-unavailable",
          title: "Service indisponible",
          status: 503,
          detail: "stock-service est arrêté (simulation).",
        });
      }
      if (state.stock.mode === "insufficient") {
        const first = request.body.items[0]!;
        return reply.code(409).type("application/problem+json").send({
          type: "https://market.local/problems/insufficient-stock",
          title: "Stock insuffisant",
          status: 409,
          detail: `${first.productId} : ${first.quantity} demandé(s), 0 disponible. Aucune réservation effectuée.`,
          shortages: [{ productId: first.productId, requested: first.quantity, available: 0 }],
        });
      }
      return reply.code(201).send({
        orderId: request.body.orderId,
        status: "RESERVED",
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
        reservations: request.body.items.map((item, index) => ({
          reservationId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          productId: item.productId,
          warehouseId: state.stock.warehouseId,
          quantity: item.quantity,
          status: "RESERVED",
        })),
      });
    },
  );

  app.post<{ Params: { orderId: string } }>(
    "/v1/inventory/reservations/:orderId/release",
    async (request, reply) =>
      reply.code(200).send({
        orderId: Number(request.params.orderId),
        status: "RELEASED",
        expiresAt: null,
        reservations: [],
      }),
  );

  app.post<{ Body: { orderId: number; amountCents: number } }>(
    "/v1/payments",
    async (request, reply) => {
      state.calls[state.calls.length - 1]!.body = request.body;
      if (state.payment.mode === "down") {
        return reply.code(503).type("application/problem+json").send({
          type: "https://market.local/problems/payment-provider-unavailable",
          title: "Prestataire de paiement indisponible",
          status: 503,
          detail: "payment-service est arrêté (simulation).",
        });
      }
      const refused = state.payment.mode === "refuse";
      return reply.code(201).send({
        paymentId: `11111111-0000-4000-8000-${String(request.body.orderId).slice(-12).padStart(12, "0")}`,
        orderId: request.body.orderId,
        amountCents: request.body.amountCents,
        currency: "EUR",
        method: "CARD",
        status: refused ? "REFUSED" : "AUTHORIZED",
        failureReason: refused ? state.payment.refusalReason : null,
        providerRef: refused ? null : "PSP-TEST-000001",
        createdAt: new Date().toISOString(),
        processedAt: new Date().toISOString(),
        refundedAt: null,
      });
    },
  );

  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("adresse des doubles inconnue");
  state.url = `http://127.0.0.1:${address.port}`;
  return state;
}
