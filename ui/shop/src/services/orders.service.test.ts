import { createOrder, validerCommande } from "./orders.service";
import { gatewayFetch } from "./gateway.server";

// On ne teste pas la gateway, on teste ce que la boutique lui envoie et ce
// qu'elle fait de ses réponses.
jest.mock("./gateway.server", () => ({ gatewayFetch: jest.fn() }));
const appel = gatewayFetch as jest.MockedFunction<typeof gatewayFetch>;

const panier = { items: [{ productId: 1, quantity: 2 }] };

// L'identité ne vient PAS du navigateur : le route handler la lit dans la
// session et la passe ici (ADR-015).
const client = { email: "analyst@market.test", fullName: "Alice Analyste" };

const reponse = (status: number, corps: unknown): Response =>
  ({ ok: status < 400, status, json: async () => corps }) as Response;

describe("validerCommande", () => {
  it("accepte un panier conforme", () => {
    expect(validerCommande(panier).valide).toBe(true);
  });

  it("refuse plus de 50 articles : c'est la contrainte CHECK de orders.orders", () => {
    const { valide, message } = validerCommande({
      ...panier,
      items: [{ productId: 1, quantity: 51 }],
    });
    expect(valide).toBe(false);
    expect(message).toMatch(/50 articles/);
  });

  it("refuse un panier vide", () => {
    expect(validerCommande({ ...panier, items: [] }).message).toBe("Le panier est vide.");
  });
});

describe("createOrder", () => {
  it("n'appelle même pas la gateway si le panier est invalide", async () => {
    const resultat = await createOrder({ ...panier, items: [] }, client, "cle-1");

    expect(appel).not.toHaveBeenCalled();
    expect(resultat).toMatchObject({ ok: false, status: 400 });
  });

  it("laisse à la saga tout son budget : délai plus long que celui des lectures", async () => {
    appel.mockResolvedValue(reponse(201, { orderRef: "ORD-00130001" }));

    await createOrder(panier, client, "cle-7");

    const delai = appel.mock.calls[0]?.[2];
    expect(delai).toBeGreaterThanOrEqual(15_000); // REQUEST_TIMEOUT_MS d'orders-service
  });

  it("envoie la clé d'idempotence et n'envoie AUCUN prix", async () => {
    appel.mockResolvedValue(reponse(201, { orderRef: "ORD-00130001" }));

    await createOrder({ ...panier, shippingCity: "Lyon" }, client, "cle-42");

    const [chemin, init] = appel.mock.calls[0] as [string, RequestInit];
    expect(chemin).toBe("/v1/orders");
    expect((init.headers as Record<string, string>)["idempotency-key"]).toBe("cle-42");

    const corps = JSON.parse(String(init.body));
    expect(corps).toEqual({
      customerEmail: "analyst@market.test",
      customerName: "Alice Analyste",
      channel: "WEB",
      shippingCity: "Lyon",
      items: [{ productId: 1, quantity: 2 }],
    });
    // Et toujours aucun prix, aucune référence client devinable.
    expect(corps).not.toHaveProperty("customerRef");
    expect(corps).not.toHaveProperty("totalCents");
  });

  it("remonte le detail du problem+json plutôt qu'un code nu", async () => {
    appel.mockResolvedValue(
      reponse(409, { title: "Stock insuffisant", detail: "Il ne reste que 1 unité." }),
    );

    const resultat = await createOrder(panier, client, "cle-1");
    expect(resultat).toEqual({ ok: false, status: 409, message: "Il ne reste que 1 unité." });
  });

  it("dit l'incertitude quand la gateway ne répond pas, et invite au réessai", async () => {
    appel.mockRejectedValue(new Error("timeout"));

    const resultat = await createOrder(panier, client, "cle-1");
    expect(resultat).toMatchObject({ ok: false, status: 503 });
    expect((resultat as { message: string }).message).toMatch(/pas enregistrée deux fois/);
  });
});
