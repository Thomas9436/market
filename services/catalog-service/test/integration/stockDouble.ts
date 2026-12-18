import Fastify, { type FastifyInstance } from "fastify";

// Double HTTP de auth-service (jeton technique) et de stock-service, conforme au
// contrat contracts/openapi/stock.v1.yaml. Il permet de provoquer les refus
// qu'on ne peut pas obtenir à la demande avec le vrai Stock (409 historique,
// 503 service arrêté). Le vrai bout-en-bout est dans ci/tests/e2e.
export interface StockDouble {
  url: string;
  close(): Promise<void>;
  calls: { method: string; path: string; body: unknown }[];
  mode: "ok" | "has-history" | "no-line" | "down" | "unknown-warehouse";
}

export async function startStockDouble(): Promise<StockDouble> {
  const app: FastifyInstance = Fastify({ logger: false });

  const state: StockDouble = {
    url: "",
    close: async () => app.close(),
    calls: [],
    mode: "ok",
  };

  app.post("/v1/auth/token", async () => ({
    tokenType: "Bearer",
    accessToken: "jeton-technique-de-test",
    expiresIn: 300,
    scopes: ["inventory:write"],
  }));

  app.post("/v1/inventory", async (request, reply) => {
    state.calls.push({ method: "POST", path: "/v1/inventory", body: request.body });
    if (state.mode === "down") {
      return reply.code(503).type("application/problem+json").send({
        type: "https://market.local/problems/service-unavailable",
        title: "Service indisponible",
        status: 503,
        detail: "stock-service est arrêté (simulation).",
      });
    }
    // 404 : entrepôt inconnu ou inactif. Refus DÉFINITIF — rejouer n'y changerait
    // rien, contrairement au 503 du mode "down".
    if (state.mode === "unknown-warehouse") {
      return reply.code(404).type("application/problem+json").send({
        type: "https://market.local/problems/not-found",
        title: "Entrepôt inconnu",
        status: 404,
        detail: "L'entrepôt demandé n'existe pas ou est inactif (simulation).",
      });
    }
    const body = request.body as { productId: number; warehouseId: number; quantity: number };
    return reply.code(201).send({
      productId: body.productId,
      warehouseId: body.warehouseId,
      quantity: body.quantity,
      reserved: 0,
      available: body.quantity,
      version: 0,
    });
  });

  app.delete<{ Params: { productId: string } }>(
    "/v1/inventory/:productId",
    async (request, reply) => {
      state.calls.push({
        method: "DELETE",
        path: `/v1/inventory/${request.params.productId}`,
        body: null,
      });
      if (state.mode === "has-history") {
        return reply.code(409).type("application/problem+json").send({
          type: "https://market.local/problems/product-has-history",
          title: "Suppression refusée",
          status: 409,
          detail: `${request.params.productId} a un historique de 12 mouvement(s) de stock.`,
        });
      }
      if (state.mode === "no-line") {
        return reply.code(404).type("application/problem+json").send({
          type: "https://market.local/problems/not-found",
          title: "Ressource inconnue",
          status: 404,
          detail: "Aucune ligne de stock pour ce produit.",
        });
      }
      return reply.code(204).send();
    },
  );

  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  state.url = `http://127.0.0.1:${port}`;
  return state;
}
