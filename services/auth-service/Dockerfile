# Contexte de build : la racine du dépôt (le service copie son contrat depuis
# contracts/). Voir docker-compose.yml : context: . + dockerfile: services/...
# Image épinglée par digest : le tag node:22-alpine bouge.
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS base
# npm 10 (fourni par l'image) résout les dépendances optionnelles autrement et
# refuse le package-lock.json produit par npm 11.
ENV NPM_VERSION=11.6.2
# NODE_ENV n'est pas fixé ici : en production npm ignore les devDependencies, et
# TypeScript ne serait pas installé pour compiler.
WORKDIR /app

FROM base AS deps
# bcrypt est un module natif : python3/make/g++ servent à le compiler. Ces
# paquets restent dans les étapes intermédiaires, jamais dans l'image finale.
RUN apk add --no-cache python3 make g++
COPY services/auth-service/package.json services/auth-service/package-lock.json ./
RUN npm install -g "npm@${NPM_VERSION}" && npm ci

FROM deps AS build
COPY services/auth-service/tsconfig.json ./
COPY services/auth-service/src ./src
RUN npm run build

FROM base AS prod-deps
RUN apk add --no-cache python3 make g++
COPY services/auth-service/package.json services/auth-service/package-lock.json ./
RUN npm install -g "npm@${NPM_VERSION}" && npm ci --omit=dev && npm cache clean --force

FROM base AS runtime
ENV NODE_ENV=production

# curl sert au HEALTHCHECK, absent de l'image alpine
RUN apk add --no-cache curl

COPY --from=prod-deps --chown=root:root /app/node_modules ./node_modules
COPY --from=build     --chown=root:root /app/dist ./dist
COPY --chown=root:root services/auth-service/package.json ./
COPY --chown=root:root contracts/openapi/auth.v1.yaml ./contracts/openapi/auth.v1.yaml
# La clé privée de signature n'est jamais copiée dans l'image : elle est montée
# en lecture seule au démarrage (secrets/jwt/, ignoré par Git).

USER node

ENV PORT=3000 \
    HOST=0.0.0.0 \
    OPENAPI_CONTRACT=/app/contracts/openapi/auth.v1.yaml

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/health || exit 1

# node en PID 1 (pas npm) pour recevoir SIGTERM et permettre l'arrêt propre
CMD ["node", "dist/index.js"]
