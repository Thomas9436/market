# `resolvers/` — non utilisé : service REST

Ce dossier est réservé aux **resolvers Apollo Server (GraphQL)**. Il n'est utilisé que par
`catalog-service` (API GraphQL du catalogue, étape ultérieure).

`stock-service` expose une **API REST** décrite par `contracts/openapi/stock.v1.yaml` : ses routes sont
générées depuis le contrat par `fastify-openapi-glue` et branchées sur `src/controllers/`.

Le dossier est conservé vide pour respecter l'architecture interne imposée, identique dans tous les services.
