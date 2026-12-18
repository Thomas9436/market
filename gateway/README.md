# `gateway/` — API gateway (Traefik)

**Seule entrée de la plateforme.** Le site e-commerce et le dashboard data n'appellent que la gateway,
jamais un microservice en direct. Version épinglée : **`traefik:v3.7.19`**.

| Fichier | Rôle |
|---|---|
| [`traefik.yml`](traefik.yml) | configuration **statique** : entrées, journal d'accès, métriques, sonde (lue au démarrage) |
| [`dynamic/market.yml`](dynamic/market.yml) | configuration **dynamique** : routeurs, middlewares, timeouts (rechargée à chaud) |

Tout est en **fichiers versionnés**, pas en labels Docker : la configuration se lit d'un coup d'œil et
elle est relisible en revue.

```bash
python market.py up                     # démarre les bases, les 5 API et la gateway
curl http://localhost:8080/v1/orders    # 401 : pas de jeton
JETON=$(python market.py token admin@market.test)
curl -H "Authorization: Bearer $JETON" "http://localhost:8080/v1/orders?limit=2"
```

## Qui décide quoi

| Décision | Où | Comment |
|---|---|---|
| **401** jeton absent, invalide ou expiré | **gateway** | middleware `auth-forward` → `GET /v1/auth/verify` d'`auth-service` (ForwardAuth), qui revérifie la signature RS256 |
| **403** rôle insuffisant | **service** | `x-required-roles` du contrat OpenAPI, `@requireRoles` du contrat GraphQL |
| Limitation de débit | gateway | `rate-limit` 50 req/s (rafale 100) ; `rate-limit-login` **10/min** sur la connexion |
| Timeouts | gateway | `serversTransports.market` : 2 s pour établir la connexion, 20 s pour l'en-tête de réponse |

Les services **revérifient le jeton** même derrière la gateway (défense en profondeur) : ils sont
joignables sur le réseau Docker, donc ils ne font jamais confiance aux en-têtes `X-Auth-*` posés par
Traefik.

## Table de routage

| Chemin | Service | Middlewares |
|---|---|---|
| `POST /v1/auth/login` | auth | `secure-headers`, **`rate-limit-login`** |
| `/v1/auth/refresh`, `/v1/auth/logout`, `/v1/auth/token`, `/.well-known/jwks.json` | auth | `publique` |
| `/v1/me`, `/v1/admin/*` | auth | `protege` (401 à la gateway) |
| `/v1/orders*` | orders | `protege` |
| `/v1/inventory*`, `/v1/warehouses*` | stock | `protege` |
| `/v1/payments*` | payment | `protege` |
| `/graphql` | catalog | `publique` (voir ci-dessous) |

Deux choix à expliquer au jury :

- **`/v1/auth/verify` n'est pas exposé** : il ne sert qu'au ForwardAuth, en interne.
- **`/graphql` n'a pas de ForwardAuth**, et c'est volontaire : en GraphQL les droits sont **par champ**
  (`@requireRoles`) et le champ `health` est public. `catalog-service` renvoie lui-même de vrais 401 et
  403 et journalise les refus dans `ops.app_logs` ; la gateway se limite donc à la limitation de débit.
  Un ForwardAuth ici interdirait le champ public et contredirait le contrat.

Ne sont **pas** routés, donc inaccessibles depuis la gateway : les `/metrics` des services, les pages
`/docs` (Swagger, local uniquement) et les sondes `/health` et `/ready`.

## Tableau de bord et métriques

- Tableau de bord Traefik : <http://localhost:8090/dashboard/> — routeurs, middlewares, état des
  services. Exposé par un **routeur explicite** sur l'entrée `admin`, publiée uniquement sur
  `127.0.0.1` (pas de mode `api.insecure`).
- Métriques Prometheus : entrée `metrics` (port 9100), **jamais publiée** sur la machine hôte ;
  Prometheus les lira depuis le réseau Docker (étape 7).
- Journal d'accès en JSON, avec `Authorization` **explicitement supprimé** : aucun jeton dans les logs.

## À venir

- Branchement de Prometheus et Grafana sur l'entrée `metrics` (étape 7).
- Arbitrage Keycloak : voir [ADR-005](../docs/adr/ADR-005-traefik-gateway.md).
- TLS : inutile en local (tout est sur `127.0.0.1`), à décrire pour la cible Kubernetes du dossier.
