import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "../../src/config/env.js";
import { resetAuthClient, serviceToken } from "../../src/clients/authClient.js";

// Un faux auth-service, lent (100 ms), qui compte les jetons demandés.
let serveur: Server;
let demandes = 0;

beforeAll(async () => {
  serveur = createServer((_req, res) => {
    demandes += 1;
    setTimeout(() => {
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ accessToken: `jeton-${demandes}`, expiresIn: 900 }));
    }, 100);
  });
  await new Promise<void>((resolve) => serveur.listen(0, "127.0.0.1", resolve));
  process.env.PG_SVC_ORDERS_PASSWORD ??= "test";
  process.env.JWKS_URL ??= "http://127.0.0.1:1/.well-known/jwks.json";
  process.env.SVC_CLIENT_SECRET = "secret-de-test-assez-long";
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  resetEnvCache();
  resetAuthClient();
});

afterAll(async () => {
  await new Promise((resolve) => serveur.close(resolve));
  delete process.env.SVC_CLIENT_SECRET;
  delete process.env.AUTH_SERVICE_URL;
  resetEnvCache();
  resetAuthClient();
});

describe("serviceToken()", () => {
  it("ne demande qu'UN jeton pour 20 commandes simultanées (bulkhead préservé)", async () => {
    const jetons = await Promise.all(Array.from({ length: 20 }, () => serviceToken()));
    expect(demandes).toBe(1);
    expect(new Set(jetons).size).toBe(1);
  });

  it("sert ensuite le jeton depuis le cache, sans nouvel appel", async () => {
    await serviceToken();
    expect(demandes).toBe(1);
  });
});
