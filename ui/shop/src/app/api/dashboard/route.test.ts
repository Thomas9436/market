/**
 * @jest-environment node
 *
 * Les deux routes du BFF qui servent le dashboard. Elles tournent **sur le
 * serveur** : un environnement jsdom n'aurait ni `Request` ni `Response`.
 *
 * Ce qui se vérifie ici ne se voit nulle part ailleurs :
 *
 *  - la liste blanche. Le navigateur choisit le chemin appelé, et l'appel part
 *    avec le jeton de la personne connectée : sans liste fermée, `/api/dashboard/
 *    admin/users` deviendrait une porte d'entrée vers l'API d'administration ;
 *  - le **relais fidèle du code HTTP**. Un 403 traduit en écran vide masquerait
 *    exactement ce que le jury vient vérifier.
 */
import { gatewayFetchAsUser } from "@/services/session.server";
import { GET } from "./[...chemin]/route";
import { POST } from "./catalogue/route";
import { GET as GET_STOCK, PUT as PUT_STOCK } from "./stock/[productId]/route";

jest.mock("@/services/session.server", () => ({
  gatewayFetchAsUser: jest.fn(),
}));

const appelGateway = jest.mocked(gatewayFetchAsUser);

function reponseGateway(status: number, corps: unknown): Response {
  return new Response(JSON.stringify(corps), {
    status,
    headers: { "content-type": status === 200 ? "application/json" : "application/problem+json" },
  });
}

const chemin = (...morceaux: string[]) => ({ params: Promise.resolve({ chemin: morceaux }) });

describe("GET /api/dashboard/[...chemin]", () => {
  beforeEach(() => appelGateway.mockReset());

  it("traduit un chemin déclaré vers la route de la gateway", async () => {
    appelGateway.mockResolvedValue(reponseGateway(200, { ordersToday: 12 }));

    const reponse = await GET(
      new Request("http://localhost/api/dashboard/overview/orders?day=2026-12-10"),
      chemin("overview", "orders"),
    );

    expect(appelGateway).toHaveBeenCalledWith("/api/v1/dashboard/overview/orders?day=2026-12-10");
    expect(reponse.status).toBe(200);
    await expect(reponse.json()).resolves.toEqual({ ordersToday: 12 });
    // Jamais de cache : un relevé du jour et un refus de rôle n'ont rien à
    // faire dans un cache partagé.
    expect(reponse.headers.get("cache-control")).toBe("no-store");
  });

  it("envoie l'onglet Commandes vers l'API Commandes, pas vers un agrégat", async () => {
    appelGateway.mockResolvedValue(reponseGateway(200, { items: [] }));

    await GET(new Request("http://localhost/api/dashboard/orders?limit=5"), chemin("orders"));

    // Les commandes récentes doivent être les vraies lignes de `orders.orders`.
    expect(appelGateway).toHaveBeenCalledWith("/v1/orders?limit=5");
  });

  it.each([
    ["admin/users"],
    ["payments"],
    ["inventory/1"],
    ["../v1/admin/users"],
  ])("ignore le chemin non déclaré « %s » sans appeler la gateway", async (demande) => {
    const reponse = await GET(
      new Request(`http://localhost/api/dashboard/${demande}`),
      chemin(...demande.split("/")),
    );

    expect(reponse.status).toBe(404);
    expect(appelGateway).not.toHaveBeenCalled();
  });

  it("relaie un 403 tel quel, avec son problem+json", async () => {
    appelGateway.mockResolvedValue(
      reponseGateway(403, { status: 403, detail: "Rôle requis : admin." }),
    );

    const reponse = await GET(
      new Request("http://localhost/api/dashboard/services"),
      chemin("services"),
    );

    expect(reponse.status).toBe(403);
    expect(reponse.headers.get("content-type")).toContain("problem+json");
    await expect(reponse.json()).resolves.toMatchObject({ detail: "Rôle requis : admin." });
  });

  it("relaie aussi un 401 et un 503, sans les transformer", async () => {
    for (const code of [401, 503]) {
      appelGateway.mockResolvedValue(reponseGateway(code, { status: code }));
      const reponse = await GET(
        new Request("http://localhost/api/dashboard/summary"),
        chemin("summary"),
      );
      expect(reponse.status).toBe(code);
    }
  });
});

describe("POST /api/dashboard/catalogue", () => {
  beforeEach(() => appelGateway.mockReset());

  function requete(corps: unknown): Request {
    return new Request("http://localhost/api/dashboard/catalogue", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corps),
    });
  }

  it("choisit lui-même le texte de la requête GraphQL", async () => {
    appelGateway.mockResolvedValue(reponseGateway(200, { data: { searchProducts: { total: 0, items: [] } } }));

    const reponse = await POST(
      requete({ operation: "DashboardProducts", variables: { text: "casque", limit: 25 } }),
    );

    expect(reponse.status).toBe(200);
    const [cible, options] = appelGateway.mock.calls[0]!;
    expect(cible).toBe("/graphql");
    const envoye = JSON.parse((options as RequestInit).body as string);
    expect(envoye.query).toContain("searchProducts");
    expect(envoye.variables).toEqual({ text: "casque", limit: 25 });
  });

  it("refuse une opération inconnue sans rien envoyer", async () => {
    const reponse = await POST(requete({ operation: "deleteProduct", variables: {} }));

    expect(reponse.status).toBe(400);
    expect(appelGateway).not.toHaveBeenCalled();
  });

  it("refuse une requête GraphQL écrite par le navigateur", async () => {
    // C'est tout l'intérêt de la liste d'opérations : une page compromise ne
    // peut pas composer sa propre requête et interroger le schéma entier avec
    // les droits de la personne connectée.
    const reponse = await POST(
      requete({ query: "{ products(ids: [1,2,3]) { priceCents } }", variables: {} }),
    );

    expect(reponse.status).toBe(400);
    expect(appelGateway).not.toHaveBeenCalled();
  });

  it("relaie le FORBIDDEN du catalogue sans le réécrire", async () => {
    // Le catalogue répond 200 avec une erreur dans le corps : c'est la forme
    // normale d'un refus GraphQL, et c'est au hook de l'interpréter.
    appelGateway.mockResolvedValue(
      reponseGateway(200, {
        errors: [{ message: "Rôle insuffisant.", extensions: { code: "FORBIDDEN" } }],
      }),
    );

    const reponse = await POST(requete({ operation: "DashboardArchiveProduct", variables: { productId: 1 } }));

    expect(reponse.status).toBe(200);
    await expect(reponse.json()).resolves.toMatchObject({
      errors: [{ extensions: { code: "FORBIDDEN" } }],
    });
  });
});

describe("/api/dashboard/stock/[productId] (ajustement du stock)", () => {
  beforeEach(() => appelGateway.mockReset());
  const produit = (id: string) => ({ params: Promise.resolve({ productId: id }) });
  const put = (corps: unknown) =>
    new Request("http://localhost/api/dashboard/stock/6", {
      method: "PUT",
      body: JSON.stringify(corps),
    });

  it("lit le stock d'un produit par l'API Stock, avec le jeton de l'utilisateur", async () => {
    appelGateway.mockResolvedValue(reponseGateway(200, { productId: 6, warehouses: [] }));
    const reponse = await GET_STOCK(new Request("http://localhost/api/dashboard/stock/6"), produit("6"));
    expect(appelGateway).toHaveBeenCalledWith("/v1/inventory/6");
    expect(reponse.status).toBe(200);
  });

  it("refuse un identifiant qui n'est pas un entier : rien ne part vers la gateway", async () => {
    const reponse = await GET_STOCK(
      new Request("http://localhost/api/dashboard/stock/x"),
      produit("../admin"),
    );
    expect(reponse.status).toBe(400);
    expect(appelGateway).not.toHaveBeenCalled();
  });

  it("envoie la version lue en If-Match (verrou optimiste) et la quantité absolue", async () => {
    appelGateway.mockResolvedValue(reponseGateway(200, { productId: 6, quantity: 60 }));
    await PUT_STOCK(put({ warehouseId: 3, quantity: 60, version: 10, reason: "RESTOCK" }), produit("6"));

    const [chemin, init] = appelGateway.mock.calls[0] as [string, RequestInit];
    expect(chemin).toBe("/v1/inventory/6");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>)["if-match"]).toBe("10");
    expect(JSON.parse(String(init.body))).toMatchObject({
      warehouseId: 3,
      quantity: 60,
      reason: "RESTOCK",
    });
  });

  it("refuse un ajustement incomplet ou absurde avant la gateway", async () => {
    for (const corps of [
      { warehouseId: 3, quantity: 60 },
      { warehouseId: 3, quantity: -1, version: 1 },
      { warehouseId: 3, quantity: 60, version: 1, reason: "VOL" },
    ]) {
      expect((await PUT_STOCK(put(corps), produit("6"))).status).toBe(400);
    }
    expect(appelGateway).not.toHaveBeenCalled();
  });

  it("relaie le 403 et le 412 du Stock tels quels", async () => {
    for (const status of [403, 412]) {
      appelGateway.mockResolvedValueOnce(reponseGateway(status, { status }));
      const reponse = await PUT_STOCK(put({ warehouseId: 3, quantity: 60, version: 1 }), produit("6"));
      expect(reponse.status).toBe(status);
    }
  });
});
