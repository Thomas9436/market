# ADR-005 — Traefik comme API gateway, ForwardAuth vers `auth-service`

- **Statut :** acceptée ; **Keycloak abandonné** (décision de l'équipe, 2026-12-11)
- **Date :** 2026-11-23
- **Volet :** 3 (plateforme et API)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-008](ADR-008-nodejs-services.md) (services Node/TypeScript),
  [ADR-003](ADR-003-mongodb-catalogue.md) (catalogue GraphQL)

## Contexte

Le sujet impose une **API gateway** qui porte l'authentification et la limitation de débit, et une
règle d'architecture : les interfaces (site e-commerce **et** dashboard data) n'appellent **que** la
gateway. Il impose aussi la répartition `401` / `403` : jeton invalide refusé à l'entrée, rôle
insuffisant refusé par le service qui détient la règle.

Deux contraintes propres au projet :

1. `auth-service` **émet déjà** les JWT (RS256, 15 min, JWKS public) et expose `GET /v1/auth/verify`,
   écrit pour ça. Keycloak, prévu à l'origine, n'est pas en place et fait l'objet d'une question
   ouverte au professeur (garder le schéma `auth` maison ou passer à Keycloak).
2. Le catalogue est en **GraphQL** : une seule route HTTP (`POST /graphql`) et des droits **par champ**,
   dont un champ public (`health`). Un contrôle « tout ou rien » à l'entrée ne convient pas.

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| **Traefik + ForwardAuth vers `auth-service`** (retenue) | Routage Docker natif, middlewares (rate limit, en-têtes), métriques Prometheus, configuration en fichiers versionnés ; réutilise la route `/v1/auth/verify` déjà écrite et testée | Un appel HTTP de plus par requête (réseau Docker, ~1 ms) |
| Traefik + plugin JWT (vérification de la signature dans la gateway) | Pas d'appel supplémentaire | Les plugins Traefik sont des modules externes à épingler et à auditer ; la clé publique serait à distribuer à la gateway ; la logique d'authentification serait dupliquée hors d'`auth-service` |
| Nginx ou Kong | Très répandus | Configuration plus verbeuse (Nginx) ou brique lourde avec sa propre base (Kong) pour un besoin que Traefik couvre nativement |
| Pas de gateway, chaque service exposé | Rien à installer | Contraire au sujet : pas d'entrée unique, pas de rate limit, chaque interface devrait connaître 5 adresses |

## Décision

**Traefik v3** (version de patch épinglée) comme unique entrée, configuré par **fichiers** dans
`gateway/` (statique + dynamique rechargée à chaud), pas par labels Docker.

- **401 à la gateway** : middleware `auth-forward` (ForwardAuth) vers `GET /v1/auth/verify`
  d'`auth-service`, qui revérifie la signature RS256 et renvoie `X-Auth-Sub` / `X-Auth-Roles`.
- **403 dans les services**, depuis leur contrat (`x-required-roles`, `@requireRoles`).
- **Défense en profondeur** : chaque service revérifie le jeton lui-même (`JWKS_URL` vers
  `auth-service`) et ne fait jamais confiance aux en-têtes posés par Traefik — les services restent
  joignables sur le réseau Docker.
- **Limitation de débit** : 50 req/s en général, **10/min sur `/v1/auth/login`** (la force brute se
  joue là ; `auth-service` verrouille en plus le compte après 5 échecs).
- **`/graphql` sans ForwardAuth**, choix assumé : les droits GraphQL sont par champ et `health` est
  public ; `catalog-service` renvoie de vrais 401/403 et journalise les refus.
- **Pas de Keycloak.** D'abord différé, il est abandonné le 2026-12-11 : `auth-service` couvre déjà
  connexion, rôles, comptes techniques, JWKS et ForwardAuth, et un fournisseur d'identité de plus
  coûterait un conteneur lourd sans rien prouver de plus. Sa base, son rôle PostgreSQL et son
  secret ont été retirés. Si un jour il s'imposait, seules l'adresse du ForwardAuth et la source du
  JWKS changeraient — un fichier, pas une architecture.

## Conséquences

**Positives**

- Une seule adresse pour les deux interfaces (`http://localhost:8080`), et le `401` est prouvable en une
  commande `curl` sans jeton.
- Les ports directs des services restent publiés sur `127.0.0.1` pour le débogage et les pages Swagger,
  sans que les interfaces y touchent.
- Métriques et journal d'accès prêts pour Prometheus et Grafana (étape 7), `Authorization` supprimé des
  logs.

**Négatives, assumées**

- `auth-service` devient un point de passage de **chaque** requête protégée : s'il tombe, la plateforme
  répond 401/503. Atténuations en place : healthcheck, `depends_on: service_healthy`, et les services
  gardent leur propre vérification (ils restent testables sans la gateway).
- Un aller-retour HTTP interne par requête protégée. Mesuré négligeable en local ; si cela devenait un
  problème, le repli est la vérification de signature dans la gateway (option 2).

## Plan B

Si Traefik posait problème, le repli est Nginx avec `auth_request` (équivalent exact du ForwardAuth) :
même découpage 401/403, même table de routage, configuration à réécrire une fois. Les services n'ont
rien à changer, puisque rien dans leur code ne dépend de la gateway.

## Suivi

- Brancher Prometheus sur l'entrée `metrics` (étape 7).
- TLS : inutile en local, à décrire pour la cible Kubernetes dans le dossier technique.
