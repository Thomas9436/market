# `auth-service` — API Auth

Connexion des utilisateurs internes, jetons techniques des services, administration des comptes.
Données : PostgreSQL, schéma **`auth`**, rôle SQL **`svc_auth`**.

- **Contrat :** [`../../contracts/openapi/auth.v1.yaml`](../../contracts/openapi/auth.v1.yaml)
- **Technologie :** Node.js 22 + TypeScript strict + Fastify, `jose` (JWT RS256), `bcrypt`
  ([ADR-008](../../docs/adr/ADR-008-nodejs-services.md))

C'est le seul fournisseur d'identité du projet : **pas de Keycloak** ([ADR-005](../../docs/adr/ADR-005-traefik-gateway.md)).
Les services valident ses JWT RS256 par la JWKS (`JWKS_URL`).

## Routes

| Route | Accès | Comportement notable |
|---|---|---|
| `POST /v1/auth/login` | publique | bcrypt ; 5 échecs → verrouillage 15 min et **429 + `Retry-After`** |
| `POST /v1/auth/refresh` | publique | **rotation** : l'ancien jeton est révoqué ; un rejeu coupe toutes les sessions |
| `POST /v1/auth/logout` | publique | `204`, idempotent, ne révèle pas si le jeton existait |
| `POST /v1/auth/token` | publique | Comptes techniques (`client_credentials`), jeton court + scopes |
| `GET /.well-known/jwks.json` | publique | Clé **publique** seule, mise en cache |
| `GET /v1/auth/verify` | publique | **ForwardAuth** Traefik : `200` + `X-Auth-Sub` / `X-Auth-Roles`, sinon `401` |
| `GET /v1/me` | tous les rôles | Rôles + **onglets autorisés** du dashboard |
| `POST /v1/admin/users` · `POST /v1/admin/roles` | **admin** | Tracé dans `ops.app_logs` |

Les routes de connexion sont forcément publiques : on ne peut pas exiger un jeton pour en obtenir un.
Elles sont protégées par bcrypt, le verrouillage après échecs et le rate limit de la gateway.

## Aucune énumération de comptes possible

Les réponses d'échec sont **identiques** que l'email existe ou non : même code, même corps, et même temps de
réponse (un hash bcrypt factice est calculé pour un email inconnu). Un compte **désactivé** répond comme un
mot de passe faux. Le compteur de tentatives est tenu **aussi pour les emails inconnus**, sinon le passage à
`429` révélerait qu'un compte existe. Aucune date de déverrouillage dans le corps : seul l'en-tête
`Retry-After`. Le verrouillage réel est tracé dans `ops.app_logs`, côté exploitation.

Vérifié par les tests : réponses comparées champ par champ, et temps de réponse mesurés.

## Jetons

| | Durée | Contenu |
|---|---|---|
| Jeton d'accès | 15 min | `sub`, `roles`, `iss`, `aud`, `exp`, `jti` — **rien de plus** |
| Refresh token | 8 h | Secret opaque ; la base ne stocke que son **SHA-256**, révocable |
| Jeton technique | 5 min (`auth.service_accounts.token_ttl_s`) | + `scopes`, pas de refresh token |

Pas d'email, pas de nom, aucun scope applicatif inutile dans le jeton d'accès : un jeton volé n'apprend rien
sur son porteur et expire vite. La clé est identifiée par un `kid`, ce qui permet une rotation sans
invalider les jetons déjà émis (deux clés publiées le temps de la transition).

## Clés RSA

```bash
python market.py jwt-keys     # ou `secrets`, ou `env` : crée secrets/jwt/ si absent
```

`secrets/jwt/jwt-private.pem` (chmod 600) et `jwt-public.pem`, **ignorés par Git**. La clé privée n'est
**pas** copiée dans l'image Docker : elle est montée en lecture seule au démarrage.

```bash
docker run -v "$PWD/secrets/jwt:/app/secrets/jwt:ro" market/auth-service:dev
```

## Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `PG_SVC_AUTH_PASSWORD` | — (**obligatoire**) | Mot de passe du rôle `svc_auth` |
| `JWT_PRIVATE_KEY_PATH` / `JWT_PUBLIC_KEY_PATH` | `/app/secrets/jwt/...` | Clés de signature |
| `JWT_KEY_ID` | `market-2026-11` | `kid` publié dans la JWKS |
| `ACCESS_TOKEN_TTL_S` / `REFRESH_TOKEN_TTL_S` | `900` / `28800` | Durées de vie |
| `MAX_FAILED_LOGINS` / `LOCKOUT_MINUTES` | `5` / `15` | Anti-force brute |
| `BCRYPT_ROUNDS` | `12` | Coût bcrypt (10 en test pour la vitesse) |

## Tests

```bash
npm run test:unit          # onglets par rôle, calcul des rôles, signature et JWKS
python market.py test-integration auth   # depuis la racine : copie jetable de la base (market_test)
```

Les tests d'intégration se connectent avec les **vrais comptes de démonstration** (`admin@market.test`…),
dont les mots de passe viennent de `.env`. Ils verrouillent volontairement un compte pour vérifier le `429`,
puis **le déverrouillent** — sans quoi il resterait bloqué 15 minutes.

## Points à connaître avant de reprendre ce code

1. **Ce service ne peut pas contourner l'authentification** : contrairement aux autres, il n'a pas de
   `AUTH_DISABLED`. Celui qui émet les jetons ne doit pas pouvoir ignorer leur vérification.
2. Il vérifie ses propres jetons avec sa **clé publique locale**, sans passer par la JWKS qu'il publie.
3. Un `sub` qui n'est pas un UUID désigne un **compte technique** : `auth.users` n'est alors pas interrogée
   (la requête échouerait sur la conversion UUID).
4. `bcrypt` est un module **natif** : le Dockerfile installe `python3`/`make`/`g++` dans les étapes
   intermédiaires uniquement. Le format bcrypt est imposé par un `CHECK` sur `auth.users.password_hash`.
