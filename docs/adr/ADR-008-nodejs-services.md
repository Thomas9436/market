# ADR-008 — Microservices en Node.js 22 + TypeScript (Fastify), contract-first

| | |
|---|---|
| **Statut** | Acceptée — 13/11/2026, mise à jour le 03/12/2026 pour le batch |
| **Volet** | 3 · Plateforme & API |
| **Remplace** | La ligne « Services : Python FastAPI » du tableau de choix de CLAUDE.md |

## Contexte

Il faut écrire 4 API REST (Commandes, Stock, Paiement, Auth) et, plus tard, une API GraphQL
(Catalogue). Contraintes du sujet et du professeur :

- **contract-first** : le contrat OpenAPI/GraphQL est écrit **avant** le code, et le code doit s'y
  conformer ; API versionnées (`/v1`) et documentées (Swagger) ;
- **résilience** à démontrer : timeout, retry, **circuit breaker montré ouvert**, bulkhead, **saga**
  avec compensation, **idempotence** ;
- **observabilité** : `/metrics` Prometheus, traces OpenTelemetry, logs JSON ;
- **RBAC** : 401 à la gateway, **403 revérifié dans chaque service**, y compris par requête GraphQL ;
- une **architecture interne imposée** (`controllers/ services/ repositories/ clients/ dto/ entities/
  security/ config/ exceptions/ resolvers/`) et des services **autonomes** (aucun package partagé) ;
- tout doit tourner en local sur un portable d'étudiant (16 Go), 4 services + une quinzaine de conteneurs.

Le reste de la plateforme est déjà posé : PostgreSQL avec **un schéma + un rôle par service**
(ADR-001), secrets en `.env` (ADR-002), ingestion batch et streaming vers le Lakehouse et transformations
avec **Apache Spark**, conformément au sujet écrit. Le sujet et le support de présentation ne
prescrivent pas de framework pour l'extraction batch depuis PostgreSQL.

## Options

| Option | Points forts | Points faibles |
|---|---|---|
| **Node.js 22 + TypeScript + Fastify** | Un seul langage pour les 4 API REST **et** la future API GraphQL (Apollo Server) **et** le dashboard ; `fastify-openapi-glue` applique le contrat au démarrage (routes générées, validation entrée **et** sortie) ; empreinte mémoire faible (~60-80 Mo/service) ; démarrage < 1 s ; écosystème direct pour tout le reste des exigences (`opossum`, `jose`, `prom-client`, OpenTelemetry) ; typage strict partagé entre DTO et contrat | L'asynchrone impose de la rigueur (pas de blocage de l'event loop) ; le typage ne protège pas à l'exécution, d'où la validation par le contrat |
| Python 3.12 + FastAPI | Même langage que le seeder et les jobs Spark ; Swagger intégré ; équipe à l'aise | **Code-first** par défaut : le schéma est *généré* depuis le code — l'inverse de l'exigence contract-first (il faut alors vérifier la conformité après coup) ; GraphQL moins naturel (Strawberry/Ariadne) ; ~2 à 3× plus de mémoire par service |
| Java 21 + Spring Boot | Standard en entreprise ; intégration de Resilience4j | ~250-400 Mo de RAM par service (×4 = 1,5 Go rien que pour les API) ; démarrage 5-15 s qui rallonge chaque `docker compose up` et chaque test e2e ; verbosité ; temps de build long dans la CI |

Points tranchés dans la même décision :

| Sujet | Choix | Pourquoi pas l'autre |
|---|---|---|
| Framework HTTP | **Fastify** | Express n'a ni validation JSON Schema intégrée ni support officiel OpenAPI ; Fastify valide nativement avec JSON Schema, ce qui est exactement ce dont le contract-first a besoin |
| Lien contrat → code | **fastify-openapi-glue** | Générer du code depuis le contrat (`openapi-generator`) produit des fichiers à regénérer et à committer ; ici le contrat est **lu au démarrage** : impossible d'avoir un code qui diverge du contrat sans que les tests tombent |
| Accès aux données | **`pg` (SQL écrit à la main)** | Un ORM (Prisma, TypeORM) veut gérer le schéma et les migrations, alors que le schéma SQL est **la pièce maîtresse du volet 1** (partitions, colonnes générées, triggers, vues, `SECURITY DEFINER`) : il reste la source de vérité, et chaque service se connecte avec **son** rôle SQL |
| Code partagé | **Aucun package commun** (consigne du professeur) | Un `@market/common` créerait un couplage entre services et un ordre de build ; on accepte la duplication de `security/` et `exceptions/` (quelques dizaines de lignes), ce qui garde chaque service déployable seul |
| Erreurs | **RFC 9457 `application/problem+json`** | Un format maison obligerait à documenter notre propre convention ; RFC 9457 est un standard, lisible par le jury et par les outils |

## Décision

**Node.js 22 LTS + TypeScript strict + Fastify**, un service = un dossier autonome, le contrat OpenAPI
chargé au démarrage par `fastify-openapi-glue` (un `operationId` = une fonction de `controllers/`).

Dépendances, toutes **épinglées** : `pg` (pool limité par service), `jose` (JWT RS256 vérifié via JWKS),
`bcrypt` (coût 12), `opossum` (circuit breaker), `undici` (client HTTP avec timeouts),
`pino` (logs JSON + `trace_id`), `prom-client` (`/metrics`), SDK OpenTelemetry
(auto-instrumentation `http` + `pg`), `zod` (validation de la configuration au démarrage),
`vitest` (tests). Image `node:22-alpine` épinglée, Dockerfile multi-stage, utilisateur non-root,
`HEALTHCHECK`.

L'ingestion **batch** depuis PostgreSQL utilise **PySpark JDBC** avec le rôle `svc_batch` et écrit
dans la zone `raw` sur MinIO. Le même environnement Spark sert aux jobs **streaming** qui lisent Kafka.
Ce choix réutilise le conteneur Spark et sa configuration S3A pour les deux modes d'ingestion.
L'import batch de `inventory.warehouses` a été validé avec le
[script PySpark](../../data/batch/spark/postgres_to_raw.py). Node.js reste le choix des API microservices.

`x-required-roles` dans le contrat est la **source unique** des droits : `security/requireRole()` la lit
dans le contrat au lieu de redéclarer la matrice en TypeScript. Un droit qui change se change à un seul
endroit, et le lint de la CI vérifie que chaque opération en déclare un.

## Conséquences

**Apports**

- Le contrat n'est pas de la documentation : il **exécute**. Une réponse non conforme est rejetée par la
  validation de sortie, donc une dérive code/contrat est impossible sans faire échouer les tests.
- Mémoire : ~300 Mo pour les 4 services (contre ~1,5 Go en Spring Boot), ce qui laisse la place à Kafka,
  Spark et MinIO sur la même machine.
- Un seul langage pour les API, le futur GraphQL et le dashboard : moins de contextes à expliquer en
  soutenance.
- Démarrage < 1 s : les tests e2e et `python market.py up` restent rapides.

**Coûts et risques**

- Deux écosystèmes de plus dans le dépôt (Node pour les API, Python/Java pour le reste) : assumé, chaque
  outil reste celui imposé par le cours.
- Pas de package partagé → duplication de `security/` et `exceptions/` dans 4 services : si une règle
  change, il faut la changer 4 fois. Atténuation : les tests de contrat et la matrice 401/403 en e2e
  détectent toute divergence.
- `bcrypt` est une dépendance native (compilation) : l'image Alpine impose `python3`/`make`/`g++` au
  stage de build. Plan B si cela pose problème : `@node-rs/bcrypt` (binaire précompilé) ou `argon2`,
  mais la contrainte `CHECK` en base impose un **hash bcrypt** — le format ne peut pas changer sans
  modifier `40_schema_auth.sql`.

**Plan B**

Si un service devait changer de langage, le contrat OpenAPI reste la frontière : il peut être
réimplémenté en FastAPI ou Spring sans toucher ni aux autres services, ni à la gateway, ni au dashboard.
C'est le bénéfice concret du contract-first.

**Question ouverte (à poser au professeur)**

`auth-service` émet lui-même les JWT (RS256 + JWKS), alors que la consigne n°9 prévoit **Keycloak**.
Les deux produisent des jetons RS256 validés par JWKS : les autres services n'ont qu'une variable
(`JWKS_URL`) à changer pour basculer. À confirmer — c'est la question ouverte n°1 de CLAUDE.md
(et l'objet du futur ADR-005).
