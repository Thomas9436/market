import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "../../src/config/env.js";
import { ServiceClient } from "../../src/clients/httpClient.js";
import { DependencyUnavailableError } from "../../src/exceptions/errors.js";

// Une dépendance qui répond 500 à tout, et compte les appels qu'elle reçoit :
// c'est ce compteur qui prouve qu'un circuit ouvert n'appelle plus personne.
let serveur: Server;
let url: string;
let appelsRecus = 0;

beforeAll(async () => {
  process.env.PG_SVC_ORDERS_PASSWORD ??= "test";
  // Aucun jeton n'est vérifié ici : seul le client HTTP sortant est testé.
  process.env.JWKS_URL ??= "http://127.0.0.1:1/.well-known/jwks.json";
  process.env.HTTP_RETRIES = "0";
  process.env.CIRCUIT_VOLUME_THRESHOLD = "3";
  process.env.CIRCUIT_RESET_TIMEOUT_MS = "60000";
  resetEnvCache();
  serveur = createServer((_req, res) => {
    appelsRecus += 1;
    res.writeHead(500, { "content-type": "application/json" }).end("{}");
  });
  await new Promise<void>((resolve) => serveur.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => serveur.close(resolve));
  delete process.env.HTTP_RETRIES;
  delete process.env.CIRCUIT_VOLUME_THRESHOLD;
  delete process.env.CIRCUIT_RESET_TIMEOUT_MS;
  resetEnvCache();
});

describe("ServiceClient — circuit breaker", () => {
  it("s'ouvre après 3 échecs, puis refuse sans appeler la dépendance", async () => {
    const client = new ServiceClient("payment-test", url);
    const appeler = () => client.call({ method: "POST", path: "/v1/payments", body: {} });

    for (let i = 0; i < 3; i += 1) {
      await expect(appeler()).rejects.toBeInstanceOf(DependencyUnavailableError);
    }
    expect(client.state).toBe("open");
    expect(appelsRecus).toBe(3);

    const debut = Date.now();
    await expect(appeler()).rejects.toThrow(/Circuit ouvert/);
    // Refus immédiat : la dépendance n'a reçu AUCUN appel de plus.
    expect(appelsRecus).toBe(3);
    expect(Date.now() - debut).toBeLessThan(100);
  });

  it("garde les échecs d'appels lents dans sa fenêtre (régression)", () => {
    // Avec la fenêtre de 10 s par défaut d'opossum, un appel qui mettait ~10 s
    // à échouer (DNS d'un conteneur arrêté) laissait au plus un échec dans la
    // fenêtre : le circuit ne s'ouvrait jamais.
    resetEnvCache();
    const client = new ServiceClient("fenetre-test", url);
    const options = (client as unknown as { breaker: { options: { rollingCountTimeout: number; timeout: number } } })
      .breaker.options;
    // Le 1er échec le plus lent est compté au bout d'un `timeout` du circuit,
    // le 3e au bout de trois : les trois doivent tenir dans la même fenêtre.
    expect(options.rollingCountTimeout).toBeGreaterThan((3 - 1) * options.timeout);
  });

  it("oublie assez vite les succès d'avant une panne pour s'ouvrir sous trafic (régression)", () => {
    // Répétition de la démo : `trafic` (≈ 1 succès/s) pendant `circuit`. Avec
    // une fenêtre de 60 s, ~55 succès d'avant la panne gardaient le taux
    // d'échec sous 50 % pendant ~45 s et le circuit restait fermé. Sous ce
    // trafic, le taux passe 50 % vers la moitié de la fenêtre : elle doit
    // donc rester courte (30 s au plus → ouvert en ~20 s).
    resetEnvCache();
    const client = new ServiceClient("trafic-test", url);
    const options = (client as unknown as { breaker: { options: { rollingCountTimeout: number } } })
      .breaker.options;
    expect(options.rollingCountTimeout).toBeLessThanOrEqual(30_000);
  });
});
