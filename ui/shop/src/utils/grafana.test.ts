import { lienTrace } from "./grafana";

describe("lienTrace", () => {
  it("ouvre Explore sur la source Tempo, avec l'identifiant de trace comme requête", () => {
    const url = new URL(lienTrace("4bf92f3577b34da6a3ce929d0e0e4736"));
    expect(url.origin).toBe("http://localhost:3010");
    expect(url.pathname).toBe("/explore");
    const volets = JSON.parse(url.searchParams.get("panes") ?? "{}");
    expect(volets.trace.datasource).toBe("tempo");
    expect(volets.trace.queries[0].query).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
  });
});
