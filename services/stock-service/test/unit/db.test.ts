import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

// Cas réel (répétition de la démo, machine saturée) : le relais de l'outbox
// tient sa transaction pendant qu'il publie sur Kafka ; Kafka répond lentement,
// PostgreSQL coupe la connexion (`idle_in_transaction_session_timeout`) et `pg`
// émet « error » sur le client SORTI du pool. Sans écouteur, Node arrêtait
// tout le service, qui ne redémarrait plus en boucle.

class ClientFactice extends EventEmitter {
  release = vi.fn();
  query = vi.fn(async (sql: string) => {
    if (sql === "SELECT pg_sleep(60)") {
      const erreur = new Error("Connection terminated unexpectedly");
      this.emit("error", erreur);
      throw erreur;
    }
    return { rows: [] };
  });
}
const client = new ClientFactice();

vi.mock("pg", () => ({
  Pool: class {
    on(): void {}
    connect = async () => client;
  },
}));
vi.mock("../../src/config/env.js", () => ({ env: () => ({ PG_STATEMENT_TIMEOUT_MS: 5000 }) }));
vi.mock("../../src/config/logger.js", () => ({ logger: () => ({ error: vi.fn() }) }));
vi.mock("../../src/config/metrics.js", () => ({ dbQueryErrors: { inc: vi.fn() } }));

const { withTransaction } = await import("../../src/config/db.js");

describe("withTransaction", () => {
  it("survit à une connexion coupée pendant la transaction et la détruit au lieu de la rendre au pool", async () => {
    await expect(withTransaction((c) => c.query("SELECT pg_sleep(60)"))).rejects.toThrow(
      "Connection terminated unexpectedly",
    );
    // Toujours vivant (aucune exception non rattrapée) ; plus d'écouteur qui traîne.
    expect(client.listenerCount("error")).toBe(0);
    expect(client.release).toHaveBeenCalledWith(expect.objectContaining({ message: "Connection terminated unexpectedly" }));
  });

  it("rend au pool une connexion saine", async () => {
    client.release.mockClear();
    await withTransaction((c) => c.query("SELECT 1"));
    expect(client.release).toHaveBeenCalledWith(undefined);
    expect(client.listenerCount("error")).toBe(0);
  });
});
