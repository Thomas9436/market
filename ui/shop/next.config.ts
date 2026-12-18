import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Active la prise en charge du `css` prop d'Emotion par le compilateur SWC.
  // Sans ça, `css={...}` finirait comme attribut inconnu dans le HTML.
  compiler: { emotion: true },
  // Sortie autonome : l'image Docker n'embarque pas tout node_modules.
  output: "standalone",
  // Aucune variable de serveur n'est exposée au navigateur : les secrets du
  // compte technique restent côté serveur (voir src/services/gateway.server.ts).
  env: {},
};

export default nextConfig;
