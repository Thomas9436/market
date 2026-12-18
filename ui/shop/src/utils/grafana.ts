/**
 * Liens vers Grafana, ouverts dans un nouvel onglet. Grafana n'est jamais
 * intégré dans la page (il serait appelé sans passer par la gateway) : on y
 * renvoie, sur la bonne vue.
 *
 * `localhost:3010` : la plateforme est locale et ses ports sont liés à
 * 127.0.0.1 (README, section Démarrage rapide).
 */
export const GRAFANA = "http://localhost:3010";

/** Explore → Tempo, ouvert directement sur une trace. */
export function lienTrace(traceId: string): string {
  const volets = {
    trace: {
      datasource: "tempo",
      queries: [
        { refId: "A", datasource: { type: "tempo", uid: "tempo" }, queryType: "traceql", query: traceId },
      ],
      range: { from: "now-24h", to: "now" },
    },
  };
  return `${GRAFANA}/explore?schemaVersion=1&orgId=1&panes=${encodeURIComponent(JSON.stringify(volets))}`;
}
