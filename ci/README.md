# `ci/` — intégration continue et tests de bout en bout

Exigence transverse du sujet : **des tests automatiques à chaque commit**.

Le dépôt est hébergé sur **GitLab**. Le pipeline **doit** être décrit dans `.gitlab-ci.yml` **à la racine**
(c'est le seul chemin que GitLab lit) ; ce fichier ne contient donc que l'enchaînement des étapes et appelle
les scripts de ce dossier. Toute la logique est ici, ce qui permet de lancer exactement la même chose en
local qu'en CI.

Les jobs tournent en **Docker-in-Docker** (`docker:27-dind`). Si le runner GitLab est en mode *shell* avec
Docker déjà installé, retirer `image`, `services` et les variables `DOCKER_*` de `.gitlab-ci.yml`.

| Script | Ce qu'il fait | En local |
|---|---|---|
| [`lint-contracts.sh`](lint-contracts.sh) | Lint des contrats OpenAPI (Spectral, version épinglée via `npx`) : règles standard + conventions Market | `bash ci/lint-contracts.sh` |
| [`check-contracts-rbac.sh`](check-contracts-rbac.sh) | Droits de chaque opération REST (`x-required-roles`) **et de chaque champ GraphQL** (`@requireRoles`) : présence, rôles connus, routes publiques en `security: []`, `operationId` uniques, **et tableaux RBAC de CLAUDE.md conformes aux contrats** | `bash ci/check-contracts-rbac.sh` |
| [`setup.sh`](setup.sh) | Génère des secrets **éphémères** (jamais ceux de l'équipe) puis `.env` | `bash ci/setup.sh` |
| [`build.sh`](build.sh) | Démarre PostgreSQL **et MongoDB** depuis zéro (volumes neufs) et charge les données + le catalogue | `bash ci/build.sh` |
| [`test.sh`](test.sh) | `verify` (25 invariants PostgreSQL) + `explain` + `restore-test` + `verify-catalog` (9 invariants MongoDB) | `bash ci/test.sh` |
| [`teardown.sh`](teardown.sh) | Arrête tout et supprime les volumes (lancé même après un échec) | `bash ci/teardown.sh` |
| [`e2e.sh`](e2e.sh) | Démarre la plateforme **entière** et joue `tests/e2e/`. Job **manuel** en CI (bouton ▶) : trop lourd pour le VPS du runner à chaque pipeline. **Règle : il doit passer en local avant toute fusion** | `python market.py e2e` |

Les preuves (`docs/evidence/`) sont publiées comme **artefact** du pipeline, conservé 30 jours.

Le job `catalogue-contrat` du même étage lance `npm run typecheck` et les **tests unitaires** de
`catalog-service` : c'est là que le schéma GraphQL est validé par `graphql-js` (directive
`@requireRoles` sur chaque champ, contrat et résolveurs synchronisés). Il ne demande aucune base.

Le lint des contrats est le **premier** étage du pipeline (`stage: contrats`) : contract-first oblige,
un contrat invalide arrête tout avant même de démarrer la base. Le second contrôle garantit que la
**matrice RBAC de CLAUDE.md ne peut pas dériver** des contrats : si un droit change dans un contrat sans
être reporté dans le document (ou l'inverse), la CI échoue et indique la commande de régénération
(`bash ci/check-contracts-rbac.sh --print`). Les règles propres au projet sont dans
[`../contracts/.spectral.yaml`](../contracts/.spectral.yaml) : chaque opération doit déclarer
`x-required-roles` avec des rôles existants, documenter ses réponses 401/403, et renvoyer ses erreurs
en `application/problem+json`.

Un échec de l'un de ces scripts fait échouer le build (`set -euo pipefail`, `ON_ERROR_STOP=1` côté SQL).

## Tests

| Dossier | Contenu |
|---|---|
| [`tests/e2e/`](tests/e2e) | Parcours complets : login → commande → paiement refusé → **stock rendu** (saga) ; 401/403 par rôle |
| [`tests/load/`](tests/load) | Tests de charge : p95/p99, **ouverture du circuit breaker** |

Les tests d'invariants SQL, eux, vivent avec la base qu'ils vérifient :
[`../data/postgres/tests/verify.sql`](../data/postgres/tests/verify.sql).

Les preuves produites (sorties de `verify`, `explain`, `restore-test`) sont versionnées dans
[`../docs/evidence/`](../docs/evidence) : c'est le plan B si une démo live échoue devant le jury.

## `tests/ui/` — parcours visuels (Playwright)

`python market.py ui` ouvre un vrai Chrome, parcourt la vitrine et les cinq onglets avec chaque
rôle, capture chaque page et échoue sur la moindre erreur de console ou requête en échec. Voir
[`tests/ui/README.md`](tests/ui/README.md).
