# Market — plateforme data end-to-end pour un e-commerçant

> Projet final · Mastère Spécialisé Data & Generative AI Engineering · Bloc 1 — Fondations techniques
>
> Une plateforme qui permet à l'équipe de **Market** (e-commerce fictif) de voir ses ventes en direct, suivre
> les commandes, gérer le catalogue, surveiller les entrepôts et la santé de la plateforme.
> **Tout tourne en local, avec Docker. Rien n'est déployé.**

---

## Sommaire

1. [Démarrage rapide](#1-démarrage-rapide)
2. [Prérequis](#2-prérequis)
3. [Où en est le projet](#3-où-en-est-le-projet)
4. [Architecture](#4-architecture)
5. [Choix des technologies](#5-choix-des-technologies)
6. [Organisation du dépôt](#6-organisation-du-dépôt)
7. [Les secrets (mots de passe)](#7-les-secrets-mots-de-passe)
8. [PostgreSQL : ce qui est en place](#8-postgresql--ce-qui-est-en-place)
9. [Toutes les commandes](#9-toutes-les-commandes)
10. [Tests et preuves pour le jury](#10-tests-et-preuves-pour-le-jury)
11. [Dépannage](#11-dépannage)

---

## 1. Démarrage rapide

```bash
git clone <url-du-dépôt> market-platform
cd market-platform
python market.py up
```

C'est tout. Cette commande :

1. crée `secrets/SECRETS.md` avec des mots de passe aléatoires (s'il n'existe pas) ;
2. génère le fichier `.env` à partir de ce fichier ;
3. démarre PostgreSQL (schémas, rôles, index, partitions) **et MongoDB** (collection `products`,
   validation JSON Schema, index texte, utilisateur `svc_catalog`) ;
4. démarre MinIO et initialise les quatre buckets du Lakehouse ;
5. charge les données de démonstration (≈ 2 minutes la première fois) : PostgreSQL **et** les
   300 produits du catalogue dans MongoDB ;
6. construit et démarre l'**API du dashboard**, les pages du dashboard, les **5 API** (Commandes, Stock,
   Paiement, Catalogue, Auth) et la **gateway Traefik**, puis attend que toutes les sondes soient vertes ;
7. affiche comment se connecter.

Tout passe ensuite par **une seule adresse**, la gateway : <http://localhost:8080>.
Le **site e-commerce** est servi sur <http://localhost:3000> — c'est son serveur Next qui appelle la
gateway, jamais le navigateur (voir [`ui/shop/`](ui/shop/README.md)).

```bash
JETON=$(python market.py token admin@market.test)
curl -H "Authorization: Bearer $JETON" "http://localhost:8080/v1/orders?limit=2"
curl http://localhost:8080/v1/orders            # 401 : la gateway refuse sans jeton
```

Pour travailler uniquement sur le stockage objet, lancez `python market.py minio`. Le [guide MinIO](data/minio/README.md)
donne les paramètres de connexion pour Spark et la console.

Vérifiez ensuite que tout est correct :

```bash
python market.py verify      # 28 tests doivent afficher PASS
```

> **macOS / Linux** : `make up`, `make verify`… font la même chose.
> **Windows** : utilisez `python` (pas `python3`) dans PowerShell, avec Docker Desktop démarré.

---

## 2. Prérequis

| Outil | Version | Vérifier avec | Remarque |
|---|---|---|---|
| Docker Desktop (ou Docker Engine + Compose v2) | Docker ≥ 24, Compose ≥ 2.20 | `docker compose version` | Sous Windows : moteur **WSL 2** activé |
| Python | ≥ 3.10 | `python --version` | Sert uniquement au script `market.py` (aucune librairie à installer) |
| Git | toute version récente | `git --version` | |
| Mémoire | 4 Go libres pour cette étape, 12 Go conseillés pour la plateforme complète | | Docker Desktop → Settings → Resources |

Le port **5432** doit être libre (sinon, voir [Dépannage](#11-dépannage)).

---

## 3. Où en est le projet

Le projet suit le cahier des charges dans l'ordre : on pose d'abord les données (volet 1), puis on construit
les services, le temps réel, le Data Lake et l'observabilité par-dessus.

Le [guide du service Catalogue](services/catalog-service/README.md) décrit le démarrage de GraphQL avec MongoDB et la démonstration de commande.

| Étape | Contenu | Volet | État |
|---|---|---|---|
| **1** | **PostgreSQL** : 5 schémas, rôles par service, contraintes, index, partitions, données générées, sauvegarde/restauration testée, logs + purge, tests en CI | 1 | ✅ Fait |
| **2** | **MongoDB** : catalogue (même `product_id` que PostgreSQL), validation JSON Schema, index texte, CRUD en GraphQL | 1 | ✅ Fait |
| **3** | **Microservices + API** : REST Commandes/Stock/Paiement et **GraphQL Catalogue**, contrats écrits d'abord, saga, résilience | 3 | ✅ Fait — les 5 services tournent ensemble, saga prouvée de bout en bout ; résilience **démontrée** : circuit breaker ouvert puis refermé, bulkhead, limitation de débit (429), test de charge Locust |
| **4** | `auth-service` : JWT RS256 + JWKS et API `/v1/admin/*` ; `gateway/` **Traefik** : 401 par ForwardAuth, limitation de débit | 3 | ✅ Fait, **sans Keycloak** : `auth-service` émet lui-même les jetons ([ADR-005](docs/adr/ADR-005-traefik-gateway.md)) |
| 5 | Kafka + Spark Structured Streaming : chiffres du jour, alertes, exactly-once, checkpoint | 4 | ✅ Kafka, relais de l'outbox des **commandes et du stock** ([ADR-006](docs/adr/ADR-006-kafka-outbox-evenements.md)) ; **trois flux** — logistique ([ADR-012](docs/adr/ADR-012-stock-temps-reel-watermark.md)), commandes rapprochées de PostgreSQL ([ADR-013](docs/adr/ADR-013-releve-horaire-des-commandes.md)), **chiffres du jour en temps réel** (socle batch ∪ `order_paid`, [ADR-016](docs/adr/ADR-016-chiffres-du-jour-en-temps-reel.md)), boutique ([ADR-014](docs/adr/ADR-014-cas-usage-temps-reel-boutique.md)) ; **quatre cas d'usage** (rupture proche, entrepôt saturé, panier abandonné, pic de fraude) ; watermark, état, checkpoint, déduplication `event_id` ; **suivi du flux** (messages/s, retard, erreurs) |
| 6 | Data Lake MinIO + Delta Lake (raw/staging/curated/consumption), **batch PySpark** ([ADR-010](docs/adr/ADR-010-pyspark-pour-le-batch.md)), qualité, catalogue, time-travel | 2 | ✅ 4 zones aux règles contrôlées ([ADR-004](docs/adr/ADR-004-minio-delta-lake-quatre-zones.md)), quarantaine bloquante, courriel pseudonymisé dès `staging`, **catalogue généré** et **time-travel démontré** |
| 7 | Observabilité : Prometheus, Grafana, OpenTelemetry, alertes | 3 | ✅ Prometheus (11 cibles, 10 règles) et Grafana (3 tableaux de bord) **provisionnés**, **traces OpenTelemetry** de la gateway aux services vers Tempo, suivi du flux Kafka ([ADR-007](docs/adr/ADR-007-observabilite-prometheus-grafana.md)) |
| **8** | `ui/shop/` : **un seul front** — site e-commerce ([ADR-009](docs/adr/ADR-009-site-ecommerce-nextjs.md)) **+ dashboard 5 onglets selon le rôle connecté** ([ADR-011](docs/adr/ADR-011-front-unique-boutique-et-dashboard.md)), **appelle seulement la gateway** | tous | ✅ catalogue (chaque produit a son **dessin de sous-catégorie**), fiche produit, **panier, commande (`Idempotency-Key`) et suivi** ; **connexion (cookie `httpOnly`), espace `/compte` (profil, rôles, commandes du compte et avancement de la commande en cours) et les 5 onglets servis selon `allowedTabs`** ; historique des ventes 30 jours, **ajustement du stock** et courbes Prometheus dans l'application ; 253 tests Jest |
| **8b** | **Tests de bout en bout** : la plateforme entière, par ses deux seules portes (`python market.py e2e`) | transverse | ✅ 158 tests — parcours boutique, saga avec compensation, 401/403 **lus dans les contrats**, onglets par rôle |
| 9 | Dossier technique (15-25 p.) + préparation de la soutenance | — | ⏳ |

---

## 4. Architecture

### Architecture cible (vue d'ensemble)

```mermaid
flowchart TB
  subgraph Sources["Sources"]
    GEN["Générateur d'événements<br/>clics, paniers, commandes"]
  end
  subgraph Edge["Entrée"]
    TRAEFIK["Traefik<br/>API gateway"]
    KC["auth-service<br/>JWT RS256 · rôles"]
  end
  subgraph Services["Microservices"]
    ORD["Commandes<br/>REST"]
    STK["Stock<br/>REST"]
    PAY["Paiement<br/>REST"]
    CAT["Catalogue<br/>GraphQL"]
    DASH["API Dashboard"]
  end
  subgraph Stockage["Stockage opérationnel"]
    PG[("PostgreSQL<br/>orders · inventory · payments · auth · ops")]
    MG[("MongoDB<br/>catalog")]
  end
  subgraph Streaming["Temps réel"]
    KAFKA[["Kafka"]]
    SPARK["Spark Structured Streaming"]
  end
  subgraph Lake["Lakehouse (MinIO + Delta Lake)"]
    RAW["raw"] --> STG["staging"] --> CUR["curated"] --> CONS["consumption"]
  end
  subgraph Obs["Observabilité"]
    PROM["Prometheus"] --> GRAF["Grafana"]
  end
  BATCH["Batch PySpark"]
  UI["Front Market<br/>(boutique + 5 onglets selon le rôle)"]

  UI --> TRAEFIK --> ORD & STK & PAY & CAT & DASH
  TRAEFIK -.vérifie le jeton.-> KC
  ORD --> STK & PAY & CAT
  ORD & STK & PAY --> PG
  CAT --> MG
  GEN --> KAFKA
  ORD -- outbox --> KAFKA
  STK -- outbox --> KAFKA
  KAFKA --> SPARK --> RAW
  SPARK --> DASH
  BATCH -- export --> RAW
  BATCH -- purge logs --> PG
  Services -.métriques.-> PROM
```

### Ce qui est en place à l'étape 1

```mermaid
flowchart LR
  CLI["python market.py up"] --> SEC["secrets/SECRETS.md → .env"]
  SEC --> PGC["conteneur postgres<br/>(init/00 → 99)"]
  PGC --> SEED["conteneur seeder<br/>(données de démo)"]
  SEED --> JSON["data/seed/catalog_products.json<br/>(réutilisé par MongoDB)"]
  PGC -.option.-> PGA["pgAdmin :5050"]
```

---

## 5. Choix des technologies

Chaque choix important a sa fiche **ADR** dans [`docs/adr/`](docs/adr). Résumé :

| Besoin | Choix | Pourquoi (en une phrase) | ADR |
|---|---|---|---|
| Commandes, stock, paiement | **PostgreSQL 16** | Transactions ACID et contraintes : aucune survente, aucun paiement en double (choix **C** de CAP) | [001](docs/adr/ADR-001-postgresql-donnees-transactionnelles.md) |
| Catalogue produits | **MongoDB 8** | Chaque catégorie a des caractéristiques différentes (autonomie, pointure…) : schéma souple | [003](docs/adr/ADR-003-mongodb-catalogue.md) |
| Environnement | **Docker Compose** | Une commande, reproductible, léger ; Kubernetes présenté comme cible de production | [002](docs/adr/ADR-002-environnement-local-et-secrets.md) |
| Secrets | **`SECRETS.md` (ignoré par Git) → `.env`** | Lisible, généré automatiquement, lu par Compose, Python et Node.js, jamais commité | [002](docs/adr/ADR-002-environnement-local-et-secrets.md) |
| Authentification | **`auth-service` maison** (JWT RS256, 15 min, JWKS) | Connexion, rôles, comptes techniques et renouvellement de jeton sur le schéma `auth` (bcrypt) ; la route `/v1/auth/verify` sert de ForwardAuth à la gateway. **Pas de Keycloak** : un conteneur lourd de plus pour le même résultat | [005](docs/adr/ADR-005-traefik-gateway.md) |
| API gateway | **Traefik** | Routes et middlewares en fichiers versionnés (ForwardAuth, rate limit), métriques Prometheus et traces natives | [005](docs/adr/ADR-005-traefik-gateway.md) |
| Services | **Node.js 22 + TypeScript + Fastify** (REST, contrat chargé par `fastify-openapi-glue`), **Apollo Server** (GraphQL) ; **FastAPI** pour le BFF du dashboard | Contract-first appliqué : le service démarre depuis son contrat (`contracts/`), qui valide entrées et sorties ; Swagger UI fourni | [008](docs/adr/ADR-008-nodejs-services.md) |
| Temps réel | **Kafka (KRaft) + Spark Structured Streaming** | Kafka = journal rejouable ; Spark = fenêtres, état, watermark, checkpoint, exactly-once. **Pas de Flink** (consigne) | [006](docs/adr/ADR-006-kafka-outbox-evenements.md) |
| Data Lake | **MinIO + Delta Lake** | Stockage objet compatible S3 en local ; Delta = historique, time-travel, écritures atomiques | [004](docs/adr/ADR-004-minio-delta-lake-quatre-zones.md) |
| Batch | **PySpark** | Même moteur que le streaming, écriture Delta native : export PostgreSQL → zone raw, purge des logs, maintenance des partitions (écart assumé à la consigne « Java Spring Batch ») | [010](docs/adr/ADR-010-pyspark-pour-le-batch.md) |
| Observabilité | **Prometheus + Grafana + OpenTelemetry** | Standard du marché, tableaux de bord et alertes, traces de bout en bout | [007](docs/adr/ADR-007-observabilite-prometheus-grafana.md) |

---

## 6. Organisation du dépôt

**Cette arborescence est imposée par le professeur : c'est la base obligatoire du dépôt.**

```text
market/
├── contracts/                 ← LES CONTRATS, ÉCRITS D'ABORD (rien n'est exécuté ici)
│   ├── openapi/                 APIs REST : orders, inventory, payments, auth, dashboard (.yaml)
│   ├── graphql/                 catalog.graphql (API du catalogue)
│   └── events/                  JSON Schema des messages Kafka
│
├── services/                  ← UN DOSSIER PAR MICROSERVICE (volet 3)
│   ├── orders-service/          REST · PostgreSQL `orders`   · orchestre la saga
│   ├── stock-service/           REST · PostgreSQL `inventory`
│   ├── payment-service/         REST · PostgreSQL `payments`
│   ├── catalog-service/         GraphQL · MongoDB `catalog`
│   └── auth-service/            REST · PostgreSQL `auth` · émet les JWT (RS256, 5 rôles) + API /v1/admin/*
│
├── data/                      ← DONNÉES, TEMPS RÉEL, LAKEHOUSE (volets 1, 2, 4)
│   ├── postgres/                ✅ init/ (schémas, rôles, droits), sql/, scripts/, tests/verify.sql
│   ├── mongodb/                 catalogue : validation, index texte
│   ├── kafka/                   topics (partitions, rétention), mode KRaft
│   ├── spark/                   cluster local, connecteurs Delta et Kafka
│   ├── rabbitmq/                (bonus non réalisé) dossier réservé, vide
│   ├── minio/                   buckets raw/staging/curated/consumption
│   ├── streaming/
│   │   ├── event-producer/        clics, paniers, commandes → Kafka
│   │   └── spark-jobs/            Spark Structured Streaming : fenêtres, alertes
│   ├── lakehouse/               jobs/ (4 zones), quality/, catalog/ (catalogue de données)
│   ├── batch/spark/             PySpark (ADR-010) : export PostgreSQL → raw, relevés, purge, partitions
│   ├── batch/spring-batch/      notes de conception du batch Java Spring (vide, renvoie à batch/spark/)
│   ├── dashboard-api/           API du dashboard (BFF) : sert les agrégats Spark, 403 selon le rôle
│   ├── generator/               ✅ données de démonstration (graine fixe)
│   ├── seed/                    catalogue généré, partagé PostgreSQL ↔ MongoDB (ignoré par Git)
│   └── pgadmin/                 outil d'inspection (python market.py tools)
│
├── gateway/                   ← TRAEFIK : seule entrée, vérifie le JWT (401), rate limit
├── observability/             ← prometheus/ · grafana/ · otel-collector/
├── ui/                        ← APPLICATION MARKET (5 onglets) : appelle SEULEMENT la gateway
│
├── ci/                        ← INTÉGRATION CONTINUE
│   ├── setup.sh build.sh test.sh teardown.sh   la logique, exécutable aussi en local
│   └── tests/                   e2e/ (158 tests : parcours, saga, RBAC, onglets) · load/ (charge, circuit breaker)
├── docs/
│   ├── adr/                     ✅ fiches de décision (ADR)
│   ├── data-model/              ✅ schémas de données
│   ├── architecture/            schémas d'architecture
│   ├── dossier-technique/       document de 15-25 pages
│   ├── soutenance/              plan et scénario de démo
│   └── evidence/                ✅ preuves (EXPLAIN, tests, restauration)
│
├── docker-compose.yml         ← tous les conteneurs du projet
├── .env.example               ← variables à remplir (généré par `market.py env`, aucune valeur)
├── README.md                  ← ce fichier
│
│  (hors arborescence imposée, conservés par l'équipe)
├── market.py                  ← LE point d'entrée : python market.py <commande>
├── Makefile                   ← raccourcis macOS/Linux (make up…)
├── CLAUDE.md                  ← contexte du projet pour l'assistant
├── secrets/                   ← SECRETS.example.md (versionné) + SECRETS.md (ignoré par Git)
├── backups/                   ← sauvegardes PostgreSQL (ignorées par Git)
└── .gitlab-ci.yml             ← appelle les scripts ci/*.sh (GitLab ne lit que ce chemin)
```

Chaque dossier contient un court `README.md` qui dit ce qu'il contiendra et à quelle étape.
Index détaillés : [`contracts/`](contracts/README.md) · [`services/`](services/README.md) ·
[`data/`](data/README.md) · [`observability/`](observability/README.md) · [`ci/`](ci/README.md).

### Comment s'y retrouver

| Je cherche… | C'est dans… |
|---|---|
| La description d'une API avant de coder | `contracts/` (OpenAPI, GraphQL, événements) |
| Un microservice métier | `services/<nom>-service/` |
| Une base, Kafka, Spark, le Lakehouse, le batch | `data/` |
| L'entrée du système, le JWT, le rate limit | `gateway/` |
| Les métriques, dashboards et traces | `observability/` |
| L'application à 5 onglets | `ui/` |
| Les tests automatiques et la CI | `ci/` (+ `.gitlab-ci.yml` à la racine) |

### Deux pièges de nommage à connaître

1. **`stock-service` utilise le schéma PostgreSQL `inventory`** (rôle `svc_inventory`), et
   **`payment-service` le schéma `payments`** (rôle `svc_payments`). Les dossiers suivent l'arborescence
   imposée, mais **aucun schéma ni rôle SQL n'a été renommé** : les routes restent `/v1/inventory` et
   `/v1/payments`, et `python market.py psql inventory` fonctionne toujours.
2. **`data/` contient du code et de la configuration versionnés** (ce n'est pas un dossier de données
   locales). Seul `data/seed/` a son contenu ignoré par Git, car il est régénéré par le seeder.

## 7. Les secrets (mots de passe)

**Règle : aucun mot de passe dans le code ni dans Git.**

```mermaid
flowchart LR
  A["SECRETS.example.md<br/>(modèle, versionné)"] -- "python market.py secrets" --> B["SECRETS.md<br/>(mots de passe aléatoires,<br/>ignoré par Git)"]
  B -- "python market.py env" --> C[".env<br/>(ignoré par Git)"]
  C --> D["docker compose"]
  C --> E["générateur Python"]
  C --> F["batch PySpark<br/>lit .env"]
```

- **Pour trouver un mot de passe** (pgAdmin, DBeaver, compte de démo) : ouvrez `secrets/SECRETS.md`.
- **Pour changer un mot de passe PostgreSQL** : modifiez-le dans `secrets/SECRETS.md`. Les rôles PostgreSQL
  sont créés au premier démarrage. La commande `python market.py reset` recrée ces rôles et efface tous les
  volumes locaux, y compris MinIO.
- **Pour changer un mot de passe MinIO** : modifiez-le dans `secrets/SECRETS.md`, puis lancez `python market.py minio`.
- **En équipe** : chacun a son propre `SECRETS.md`. Ne l'envoyez jamais dans Git, Slack ou un mail.
- **`.env.example`** (à la racine, versionné) liste **les variables du modèle, sans aucune valeur** : il montre ce
  qu'il faut renseigner sans rien divulguer. Il est régénéré automatiquement par `python market.py env`, donc
  ne le remplissez pas à la main. Le vrai `.env` et `secrets/SECRETS.md` restent **hors du dépôt**
  (`.gitignore`), et la CI le vérifie à chaque push (job *Aucun secret dans le dépôt*).

---

## 8. PostgreSQL : ce qui est en place

### 8.1 Se connecter

| Outil | Comment |
|---|---|
| Terminal | `python market.py psql` (admin) ou `python market.py psql orders` (vue du service Commandes) |
| pgAdmin | `python market.py tools` → http://localhost:5050 (email et mot de passe dans `SECRETS.md`) |
| DBeaver, DataGrip, VS Code | hôte `localhost`, port `5432`, base `market`, utilisateur `market_admin`, mot de passe `POSTGRES_PASSWORD` |

### 8.2 Les schémas

| Schéma | Rôle SQL | Dossier du service | Tables principales |
|---|---|---|---|
| `orders` | `svc_orders` | `services/orders-service/` | `customers`, `orders`, `order_items`, `order_status_history`, `idempotency_keys`, `outbox` |
| `inventory` | `svc_inventory` | **`services/stock-service/`** | `warehouses`, `stock`, `reservations`, `stock_movements`, `outbox` |
| `payments` | `svc_payments` | **`services/payment-service/`** | `payments` |
| `auth` *(bonus)* | `svc_auth` | `services/auth-service/` | `users`, `roles`, `user_roles`, `service_accounts`, `refresh_tokens` |
| `ops` *(bonus)* | `svc_batch`, `grafana_reader` | `data/batch/spark/`, `observability/` | `app_logs` (partitionnée par jour), `purge_history` |

> Les noms de dossiers viennent de l'arborescence imposée ; **les schémas et les rôles PostgreSQL n'ont pas
> été renommés**. `stock-service` possède donc le schéma `inventory` et `payment-service` le schéma
> `payments` — y compris dans `python market.py psql inventory` et dans les routes `/v1/inventory`.

Diagrammes détaillés et dictionnaire : [`docs/data-model/postgresql.md`](docs/data-model/postgresql.md).

### 8.3 Ce qui répond au cahier des charges (volet 1)

| Exigence | Où |
|---|---|
| Un schéma et un rôle par service, un service ne lit jamais les tables d'un autre | `00_roles…sh`, `90_grants.sql` · tests 15-21 |
| Pas de clé étrangère entre services, liens vérifiés par le code | `COMMENT ON COLUMN … product_id` · test 10 |
| Clés étrangères et contrôles sur quantités et montants | `CHECK` sur toutes les quantités/montants · tests 11-14 |
| Commande enregistrée en entier ou pas du tout | transaction + co-partitionnement `orders`/`order_items` · tests 2-3 · **prouvé** par `python market.py verify` → `docs/evidence/order_rollback.txt` |
| Saga : stock rendu si le paiement échoue | statuts `RELEASED` · tests 6-9 |
| Idempotence | `idempotency_keys`, `UNIQUE` réservation et paiement |
| Index + `EXPLAIN` avant/après | `python market.py explain` → `docs/evidence/explain_demo.txt` |
| Découper les grosses tables (commandes par date) | partitions mensuelles `orders_AAAA_MM` · test 22 |
| Sauvegarde **et restauration testée** | `python market.py restore-test` — **PostgreSQL et MongoDB** |
| Mots de passe hachés (bcrypt) | `auth.users.password_hash` + `CHECK` de format · tests 13, 23 |
| Chaque refus 401/403 tracé | `ops.v_access_denied` · test 24 |
| Bonus : stockage des logs et purge | `ops.app_logs`, `ops.purge_logs()` |
| ADR | [`ADR-001`](docs/adr/ADR-001-postgresql-donnees-transactionnelles.md) |

### 8.4 Quelques requêtes pour explorer

```sql
-- Les commandes récentes (écran "Commandes")
SELECT order_ref, customer_display, total_cents / 100.0 AS montant_eur, status, created_at
FROM orders.v_recent_orders ORDER BY created_at DESC LIMIT 10;

-- Taux de remplissage des entrepôts (écran "Logistique")
SELECT name, fill_rate_pct, status FROM inventory.v_warehouse_fill ORDER BY fill_rate_pct DESC;

-- Produits en tension de stock (écran "Vue d'ensemble")
SELECT * FROM inventory.v_product_availability WHERE low_somewhere ORDER BY available LIMIT 10;

-- Refus d'accès des dernières 24 h
SELECT ts, service, status_code, user_sub, http_method, http_path
FROM ops.v_access_denied WHERE ts > now() - interval '1 day' ORDER BY ts DESC LIMIT 10;

-- Voir le pruning des partitions : une seule partition lue
EXPLAIN SELECT count(*) FROM orders.orders
WHERE created_at >= date_trunc('day', now()) AND created_at < date_trunc('day', now()) + interval '1 day';
```

### 8.5 Comptes de démonstration

| Email | Rôle(s) | Mot de passe (dans `SECRETS.md`) |
|---|---|---|
| admin@market.test | admin | `DEMO_ADMIN_PASSWORD` |
| catalog@market.test | catalog_manager | `DEMO_CATALOG_PASSWORD` |
| analyst@market.test, lea.martin@market.test | analyst | `DEMO_ANALYST_PASSWORD` |
| logistics@market.test | logistics | `DEMO_LOGISTICS_PASSWORD` |
| ops.lead@market.test | logistics + analyst | `DEMO_LOGISTICS_PASSWORD` |
| ancien.stagiaire@market.test | analyst (**compte désactivé**) | — |

---

## 9. Toutes les commandes

| Commande | Effet |
|---|---|
| `python market.py up` | Démarre tout et charge les données |
| `python market.py lake-run` | Exécute le batch, vérifie les ventes brutes et republie le catalogue ([guide Lakehouse](data/lakehouse/README.md#exécuter-le-batch-en-une-commande)) |
| `python market.py catalog` | Catalogue de données : origine, responsable, **fraîcheur mesurée** → `docs/evidence/data_catalog.txt` |
| `python market.py time-travel` | Mouvement de stock réel puis relecture de la version précédente → `docs/evidence/time_travel_delta.txt` |
| `python market.py down` | Arrête (les données sont gardées) |
| `python market.py reset` | **Efface toutes les données** puis redémarre (demande confirmation) |
| `python market.py status` | État des conteneurs |
| `python market.py seed --force` | Régénère les données de démo |
| `python market.py psql [orders\|inventory\|payments\|auth\|catalog\|batch\|dashboard]` | Terminal SQL avec le rôle choisi |
| `python market.py mongosh` | Terminal MongoDB sur la base `catalog` (utilisateur `svc_catalog`) |
| `python market.py token [compte]` | Jeton JWT via la gateway, pour `curl` et les démos (défaut : `admin@market.test`) |
| `python market.py verify` | 28 tests d'invariants PostgreSQL + atomicité d'une commande (tout ou rien) |
| `python market.py e2e [args]` | Tests de bout en bout sur la plateforme démarrée (les arguments vont à pytest) → `docs/evidence/e2e.txt` |
| `python market.py rbac-demo` | Droits du dashboard, rôle par rôle (401/403/200) → `docs/evidence/rbac_dashboard.txt` |
| `python market.py verify-catalog` | 12 tests d'invariants du catalogue MongoDB |
| `python market.py explain` | Démo des index → `docs/evidence/explain_demo.txt` |
| `python market.py backup` | Sauvegarde dans `backups/` |
| `python market.py restore-test` | Sauvegarde + restauration + comparaison, **des deux bases** (PostgreSQL et MongoDB) |
| `python market.py purge-logs` | Purge des logs plus vieux que `LOG_RETENTION_DAYS` |
| `python market.py kafka` | Démarre Kafka et crée les topics de [`data/kafka/topics.conf`](data/kafka/topics.conf) |
| `python market.py events [topic] [n]` | Affiche les premiers messages d'un topic (défaut : `market.orders.events`, 10) |
| `python market.py outbox-demo` | Preuve du motif outbox → `docs/evidence/kafka_outbox.txt` |
| `python market.py live` | Les **trois flux temps réel en continu** (un conteneur par flux, démarrés aussi par `up`) : l'écran se met à jour seul, sans relancer de commande |
| `python market.py live --etat` / `--arret` | Où en est chaque flux (dernières lignes du journal) / les arrêter (checkpoints conservés) |
| `python market.py live --coupure` | Arrêt **brutal** (SIGKILL) du flux des commandes, commande passée pendant la coupure, relance : reprise au checkpoint, rien perdu ni compté deux fois → `docs/evidence/checkpoint_coupure.txt` |
| `python market.py stream-stock` | Flux logistique : `market.stock.events` → `raw` → état courant → `consumption` → `docs/evidence/stock_stream_current.txt` |
| `python market.py stream-stock --rejeu` | Le même, en relisant le topic depuis le début : preuve de la **déduplication** |
| `python market.py stream-orders` | Flux des commandes : `market.orders.events` → `raw` → registre → relevé horaire de la Vue d'ensemble, **rapproché de PostgreSQL** → `docs/evidence/stream_orders_overview.txt` |
| `python market.py stream-orders --rejeu` | Le même, topic relu depuis le début : les chiffres publiés ne bougent pas |
| `python market.py clics` | Simule du trafic de boutique sur `market.shop.clicks` (`--sessions N`, `--debit N`) et **annonce** le nombre de paniers abandonnés que le flux doit retrouver → `docs/evidence/clics_simules.txt` |
| `python market.py demo [--reparer]` | **Prêt pour la démo ?** 15 vérifications avant d'entrer en salle (conteneurs, trois flux actifs, relevés frais et du jour, rapprochement avec PostgreSQL, retard Kafka, outbox vide, cibles Prometheus, aucune alerte, boutique et Grafana) ; `--reparer` relance les flux arrêtés et le batch puis revérifie → `docs/evidence/demo_pret.txt` |
| `python market.py demo --repetition` | **Répétition automatique** du script de 10 min (`docs/soutenance/demo-10min.md`) : les écrans joués dans un vrai Chrome (Playwright, `ci/tests/ui/repetition.spec.ts`), les commandes de terminal lancées au même moment (trafic, coupure du flux, circuit, time-travel), chaque étape chronométrée contre son temps cible → `docs/evidence/repetition_demo.txt`. Modifie la base : `reset` avant la vraie démo |
| `python market.py trafic [--rythme S] [--duree 3m] [--refus 15]` | **Commandes réelles en continu** par la gateway, avec la vraie saga (une toutes les ~3 s par défaut, 15 % au-dessus de 200 € donc refusées) : les chiffres du jour et les courbes de l'onglet Observabilité bougent seuls pendant la démo. Modifie la base : `reset` avant une répétition |
| `python market.py fraude [n]` | Passe `n` commandes au-dessus de 200 € pour un même client **par la gateway** : vrais refus de paiement → `docs/evidence/pic_de_fraude.txt` |
| `python market.py stream-clics` | Flux de la boutique : clics → `raw` → **fenêtres de session** → panier abandonné et pic de fraude, plus le suivi du flux → `docs/evidence/stream_clics_usecases.txt` |
| `python market.py stream-clics --rejeu` | Le même, topic relu depuis le début : les deux cas d'usage ne bougent pas |
| `python market.py observability` | Cibles collectées, règles d'alerte et chiffres mesurés → `docs/evidence/observabilite.txt` |
| `python market.py observability --alerte` | Coupe un service et **attend que l'alerte se déclenche**, puis le relance |
| `python market.py observability --traces` | Passe une vraie commande et **retrouve sa trace** dans Tempo (services traversés, opérations les plus longues) |
| `python market.py tools` | Démarre pgAdmin (5050) **et mongo-express** (8082) |

Les paramètres du jeu de données (nombre de commandes, de jours, graine…) sont en bas de
`secrets/SECRETS.md` ; après modification : `python market.py env` puis `python market.py seed --force`.

La CI s'exécute aussi en local, avec exactement les mêmes scripts que sur GitLab :

| Commande | Effet |
|---|---|
| `bash ci/setup.sh` | Secrets **éphémères** + `.env` |
| `bash ci/build.sh` | Valide le compose, repart d'un volume neuf, charge les données |
| `bash ci/test.sh` | `verify` + `explain` + `restore-test` |
| `bash ci/teardown.sh` | Arrête tout et supprime les volumes |

---

## 10. Tests et preuves pour le jury

| Preuve | Commande | Résultat attendu |
|---|---|---|
| Invariants métier, isolation, sécurité | `python market.py verify` | `28 / 28 tests réussis` |
| **Commande tout ou rien** (atomicité) | `python market.py verify` (2ᵉ partie) | `PASS: SQLSTATE 23514` — l'en-tête et la première ligne disparaissent avec la transaction, pas seulement la ligne fautive → `docs/evidence/order_rollback.txt` |
| Gain des index | `python market.py explain` | historique client **×40 à ×60**, ventes d'un produit **×15 à ×25** (selon la machine) |
| Restauration **PostgreSQL** | `python market.py restore-test` | toutes les tables et agrégats `OK` → `docs/evidence/restore_test.txt` |
| Restauration **MongoDB** | `python market.py restore-test` | `PASS: 300 produits, 9 index et options identiques` → `docs/evidence/restore_test_mongo.txt` |
| Purge des logs | `python market.py purge-logs` | partitions supprimées + ligne dans `ops.purge_history` |
| **Saga complète** (le cœur du volet 3) | voir le bloc de commandes ci-dessous | commande à 89,99 € → `PAID` ; commande à 269,97 € → `PAYMENT_FAILED`, réservations `RELEASED`, paiement `REFUSED` (`amount_above_limit`) |
| **Circuit breaker montré ouvert** | `python market.py circuit` | `payment-service` est arrêté ; les commandes échouent d'abord après les nouvelles tentatives (~5 s), puis le circuit **s'ouvre** et les suivantes sont refusées en ~250 ms (`503`, `circuitState: open`) sans appeler le paiement ; `/ready` et la jauge Prometheus `circuit_breaker_state` le montrent ouvert, le stock est inchangé (saga) ; au redémarrage, l'appel d'essai passe et le circuit **se referme** → `docs/evidence/circuit_breaker.txt` |
| **Tests d'intégration des services** | `python market.py test-integration [orders stock payment catalog auth]` | 184 tests (`app.inject()` sur une vraie base PostgreSQL) joués sur une **copie jetable** `market_test`, supprimée à la fin : la base de démo et Kafka ne reçoivent aucune commande de test, et lancer les tests sur la base de démo est refusé |
| **Bulkhead** | `python market.py bulkhead` | le paiement est ralenti à 2,5 s ; 20 commandes partent en 2 s : 10 attendent le paiement et sont payées, les 10 suivantes sont **refusées tout de suite** (`503`, « Trop d'appels simultanés vers payment-service ») au lieu de s'empiler ; le stock des refusées est rendu, le circuit reste fermé ; visible en direct dans Grafana (« Market — santé des services », panneau *Bulkhead*) → `docs/evidence/bulkhead.txt` |
| **Limitation de débit à la gateway** | `python market.py debit` | 200 requêtes en rafale : environ 150 servies, le reste refusé en **`429`** par Traefik sans atteindre le service ; 2 s plus tard la même requête repasse ; visible dans Grafana (panneau *Limitation de débit : réponses 429*) → `docs/evidence/rate_limit.txt` |
| **Test de charge (p95 / p99)** | `python market.py charge [--utilisateurs N --duree 60s]` | Locust joue un pic par la gateway (catalogue GraphQL, stock, commandes, chiffres du jour, **vraies commandes** avec saga) : débit, p50/p95/p99 par route et taux d'échec ; les `429` de la limitation de débit sont comptés à part → `docs/evidence/load_test.txt` |
| **401 à la gateway / 403 dans le service** | `curl http://localhost:8080/v1/orders` puis la même requête avec un jeton `analyst` en POST | `401` sans jeton ; `403` pour un `analyst` qui tente de créer une commande |
| **Time-travel Delta sur une vraie table** | `python market.py time-travel` | un mouvement de stock passé par l'API crée une nouvelle version de `curated/postgres/stock/` ; `versionAsOf` **et** `timestampAsOf` redonnent la quantité d'avant, et `DESCRIBE HISTORY` liste les versions → `docs/evidence/time_travel_delta.txt` |
| **Catalogue de données à jour par construction** | `python market.py catalog` | une ligne par jeu : zone, lignes, version Delta, **date du dernier commit mesurée sur la table**, responsable ; toute table Delta publiée hors catalogue est signalée → `docs/evidence/data_catalog.txt` |
| **Le courriel client ne sort jamais de `raw`** | `python market.py catalog` puis la colonne « données personnelles » | `raw/postgres/customers` porte le courriel en clair, `staging/postgres/customers` n'a plus que `email_code` (SHA-256 salé) — le job refuse même de démarrer sans `CUSTOMER_EMAIL_SALT` |
| **Une ligne fausse n'atteint pas l'écran** | `python market.py lake-run` | les contrôles de `stock_lakehouse.py` écrivent les rejets dans `curated/quarantine/…` avec un `error_reason` **et arrêtent la publication** : `curated` garde sa version précédente |
| **Chiffres du dashboard calculés par Spark, pas écrits à la main** | `python market.py lake-run` puis `JETON=$(python market.py token analyst@market.test)` et `curl -H "Authorization: Bearer $JETON" "http://localhost:8080/api/v1/dashboard/summary?day=2026-12-08"` | commandes, CA, panier moyen et unités du jour **identiques** à `gross-sales-daily`, agrégat déjà rapproché avec PostgreSQL ; `generatedAt` dit de quand datent les chiffres |
| **Droits du dashboard, rôle par rôle** | `python market.py rbac-demo` | `401` sans jeton et avec un jeton bidon ; `403` pour un `catalog_manager` sur la logistique ; `200` pour `admin`, `analyst`, `logistics` ; **401 aussi en appelant le service en direct**, sans passer par la gateway ; refus tracés dans `ops.app_logs` → `docs/evidence/rbac_dashboard.txt` |
| **Limitation de débit** | 15 appels de suite sur `/v1/auth/login` | les 5 premiers passent, puis `429` |
| **Les événements circulent vraiment** | passer une commande (bloc ci-dessous) puis `python market.py events` | deux messages pour la commande : `order_created` puis `order_paid`, même clé (`order_id`), `occurred_at` à l'heure de la commande |
| **Rien n'est perdu si Kafka tombe** (motif outbox) | `python market.py outbox-demo` | broker arrêté → commande acceptée `201` → 2 événements en attente dans `orders.outbox` **et 1 dans `inventory.outbox`** → broker redémarré → **0 en attente des deux côtés** |
| **Les mouvements de stock circulent** | réserver ou réapprovisionner du stock, puis `python market.py events market.stock.events` | un `stock_changed` par mouvement, clé = `warehouse_id`, avec `quantity_delta` et l'état après mouvement |
| **Une commande réelle arrive dans l'écran** | passer une commande sur la boutique, puis `python market.py stream-orders` | la commande apparaît dans le relevé horaire, et le job **rapproche son compte de PostgreSQL heure par heure** : un écart sur une heure révolue fait échouer la commande → `docs/evidence/stream_orders_overview.txt` |
| **Rejouer tout le topic ne change aucun chiffre** | `python market.py stream-orders --rejeu` | la zone `raw` reçoit chaque événement une deuxième fois, le registre `staging/orders-live` et le relevé horaire restent identiques (watermark `occurred_at`, dédup `event_id`, MERGE en insertion seule) |
| **Le flux alimente l'onglet Logistique** | `python market.py stream-stock` | taux de remplissage republié depuis Kafka, **identique à la vue SQL `inventory.v_warehouse_fill`** (comparaison imprimée par la commande) → `docs/evidence/stock_stream_current.txt` |
| **Déduplication (livraison « au moins une fois »)** | `python market.py stream-stock --rejeu` | topic relu depuis le début : la zone `raw` passe à `10 lignes, 5 event_id distincts`, et les chiffres publiés **ne bougent pas** (watermark sur `occurred_at` + `event_id`) |
| **Retard d'ingestion du flux** | `python market.py stream-stock` | ligne `market.stock.events : N message(s) publié(s) — retard d'ingestion : 0 message(s)` |
| **Chiffres du jour en temps réel** | flux démarrés (`python market.py live`), passer une commande sur la boutique, regarder l'onglet Vue d'ensemble | sans recharger la page, « Commandes payées » augmente de 1 et le chiffre d'affaires du montant de la commande ; la pastille dit `temps réel`, la ligne « ✓ Rapproché de PostgreSQL » confirme que les jours révolus coïncident avec la base ([ADR-016](docs/adr/ADR-016-chiffres-du-jour-en-temps-reel.md)) |
| **Checkpoint : arrêt brutal en direct** | `python market.py live --coupure` | le flux continu des commandes est tué (SIGKILL), une commande passe pendant la coupure, puis il est relancé : il reprend à son checkpoint, le compte de l'heure rejoint celui de PostgreSQL et les heures révolues restent d'accord → `docs/evidence/checkpoint_coupure.txt` |
| **Checkpoint** | relancer `python market.py stream-stock` sans nouveau message | `Aucun nouveau mouvement (checkpoint à jour)` : Kafka n'est pas relu, rien n'est recompté |
| **Panier abandonné (fenêtre de session)** | `python market.py clics` puis `python market.py stream-clics` | le simulateur annonce `60 abandons à confirmer / 49 sessions encore ouvertes` (`docs/evidence/clics_simules.txt`), et le flux publie **exactement** `351 sessions closes, 133 avec panier, 73 passées en caisse, 60 paniers abandonnés` → `docs/evidence/stream_clics_usecases.txt` |
| **Pic de fraude (fenêtre glissante, vraies commandes)** | `python market.py fraude 4`, puis `stream-orders` et `stream-clics` | 4 commandes à 224 € passent par la gateway, la saga rend le stock, `payment-service` refuse 4 fois, et l'alerte `FRAUD_SPIKE` apparaît pour `CUS-0000001` dans `GET /api/v1/dashboard/shop-activity` |
| **Santé de chaque service (onglet 5)** | `GET /api/v1/dashboard/services` avec un jeton `admin` | un état par service mesuré dans **Prometheus** : `up`, débit, part de 5xx, p95, et `OK`/`DEGRADE`/`KO` ; un `analyst` reçoit **403** (seul `admin` voit l'Observabilité) |
| **Suivi du flux (messages/s, retard, erreurs)** | `GET /api/v1/dashboard/stream` après n'importe quel flux | un relevé par flux : messages publiés, `event_id` distincts ingérés, doublons conservés, retard, **débit sur la dernière minute du topic**, messages hors contrat |
| **Alerte « rupture proche » vue du flux** | baisser un stock (`PUT /v1/inventory/{productId}`), puis `python market.py stream-stock` et `GET /api/v1/dashboard/alerts` | le produit apparaît dans les alertes avec `lastEventAt` = l'heure exacte du mouvement, et le compteur `nearStockout` augmente |
| **Messages conformes aux contrats** | `cd services/orders-service && npm run test:events` puis la même commande dans `services/stock-service` | `25` puis `17 tests réussis` : schémas compilés, exemples valides, enveloppes des deux relais validées, aucun champ personnel |
| Invariants du catalogue MongoDB | `python market.py verify-catalog` | `12 / 12 tests réussis` (format `product_id`, index uniques et texte, prix en centimes, validation qui refuse un document hors schéma) |
| Catalogue MongoDB chargé | `python market.py mongosh` puis `db.products.countDocuments()` | `300` (dont 288 actifs) |
| Droits GraphQL du catalogue | `cd services/catalog-service && npm test` | `59 tests réussis` (RBAC par champ, saga avec le Stock) |
| Contrats et matrice RBAC | `bash ci/lint-contracts.sh && bash ci/check-contracts-rbac.sh` | contrats conformes, tableaux de `CLAUDE.md` à jour |
| **Parcours réels, plateforme entière** (tests de bout en bout) | `python market.py e2e` | `158 tests réussis` : vitrine → panier → commande idempotente → suivi ; saga au-dessus de 200 € avec **stock rendu** ; 401/403 **opération par opération et rôle par rôle, lus dans les contrats** ; onglets du dashboard servis par `allowedTabs` → `docs/evidence/e2e.txt` |
| **Masquer un onglet n'est pas le contrôle** | `python market.py e2e -k forcer_l_url` | la page d'un onglet interdit s'ouvre (elle ne contient rien) et la **donnée** revient en `403`, rendu par le service appelé |
| **Un 403 ne dépend pas du corps envoyé** | `python market.py e2e -k passe_avant_la_validation` | un `analyst` qui envoie n'importe quoi sur `PUT /v1/inventory/1` reçoit `403`, pas un `400` qui lui détaillerait le schéma d'une route interdite |
| **Le front ne relaie pas n'importe quoi** | `cd ui/shop && npx jest src/app/api/dashboard` | `12 tests réussis` : seule une route déclarée est joignable (`/api/dashboard/admin/users` → `404`), et un `403` est relayé **tel quel** jusqu'au navigateur |
| Interface (boutique + 5 onglets) | `cd ui/shop && npm test && npm run typecheck` | `254 tests réussis`, aucune erreur de type |
| Isolation en direct | `python market.py psql payments` puis `SELECT * FROM orders.orders;` | `permission denied` |
| Isolation en direct (nom de dossier ≠ schéma) | `python market.py psql inventory` | connecté en `svc_inventory`, le rôle de `stock-service` |
| **Tout est mesuré** | `python market.py observability` | `11 cibles, toutes collectées`, `10 règles` chargées, et les chiffres du moment (débit, p95, refus 401/403, outbox en attente) |
| **Historique des ventes à l'écran** (batch) | `python market.py lake-run`, puis onglet Vue d'ensemble → « Ventes des 30 derniers jours » | `sales_history.py` publie `consumption/overview/sales-history.json` depuis les agrégats **déjà rapprochés de PostgreSQL** : CA par jour, évolution vs les 30 jours précédents, 10 meilleurs produits, entrepôts, canaux ; le job **s'arrête** si le CA par jour et le CA par canal divergent ; servi par `GET /v1/dashboard/sales-history` |
| **Écrire dans le stock depuis le dashboard** | onglet Logistique → « Ajuster un stock » (ou lien **Ajuster →** d'une alerte), bouton **+50** | `PUT /v1/inventory/{id}` par le BFF et la gateway, avec **`If-Match`** (verrou optimiste : `412` si une commande a bougé la ligne) ; le mouvement part sur Kafka et l'alerte disparaît au relevé suivant ; avec `analyst`, **403 du Stock** affiché sous le formulaire. Prouvé dans un vrai Chrome : `cd ci/tests/ui && npx playwright test -g "ajustement du stock"` |
| **Le Lakehouse visible dans l'application** | onglet Logistique → « Le Lakehouse derrière cet onglet » | `GET /v1/dashboard/lakehouse` (admin, analyst, logistics) : les 4 zones et leur règle, chaque jeu catalogué (source, responsable, données personnelles, fraîcheur **mesurée**) et l'**historique Delta** des tables clés, lu dans leur `_delta_log` (version, opération, lignes écrites) avec la requête `versionAsOf` pour relire la précédente |
| **Une commande suivie à travers la plateforme** | onglet Commandes → cliquer sur une référence | la saga (transitions écrites par le trigger PostgreSQL, `GET /v1/orders/{ref}`), puis `GET /v1/dashboard/order-journey` : chaque événement reçu de Kafka (partition, offset, délai de publication par l'outbox, délai d'ingestion par Spark, doublons gardés en `raw`), sa présence dans les registres dédoublonnés d'où sont recalculés les chiffres du jour, et un lien vers **sa trace** dans Grafana/Tempo. Une commande du jeu de données dit qu'elle n'est jamais passée par Kafka |
| **Courbes d'exploitation dans l'application** | `python market.py trafic`, puis onglet Observabilité → « Les dernières minutes » | `GET /v1/dashboard/services/timeseries` (admin) interroge Prometheus (`query_range`) : débit et p95 par service, réponses de **Traefik** par famille (2xx, 4xx, 429, 5xx), refus du bulkhead et état des circuits, sur 15/30/60 min ; pendant `python market.py circuit`, le badge passe à **OUVERT**. Grafana n'est **pas** intégré en iframe (la page n'appelle que la gateway) : un lien l'ouvre sur la même fenêtre |
| **L'interface tient debout, rôle par rôle** | `python market.py ui` | un vrai Chrome ouvre la vitrine, l'espace compte et les 5 onglets avec chaque rôle : zéro erreur de console, zéro requête en échec, un **HTTP 403** sur chaque onglet interdit, et une capture pleine page de chaque écran dans `ci/tests/ui/captures/` |
| **Un écran ne montre jamais un vieux chiffre sans le dire** | ouvrir l'onglet Vue d'ensemble, puis `curl` les métriques du BFF | chaque panneau porte une pastille de fraîcheur, et la jauge `market_releve_age_seconds` déclenche `ReleveDeFluxPerime` (> 1 h) ou `ReleveBatchPerime` (> 24 h) : un job Spark arrêté ne provoque aucune erreur HTTP, c'est la seule façon de le voir |
| **Une alerte se déclenche vraiment** | `python market.py observability --alerte` | `payment-service` arrêté → `ServiceInjoignable` passe de `inactive` à `pending` puis **`firing`** en ~90 s, puis le service est relancé |
| **Une requête suivie de bout en bout** | `python market.py observability --traces` | une commande passée par la gateway donne **une seule trace** qui traverse gateway, commandes, catalogue, stock et paiement ; la commande échoue si la trace ne traverse qu'un service |
| **Suivi du flux Kafka** | tableau de bord Grafana « traces et flux Kafka » | messages/s par topic et décalage des groupes de consommateurs, lus du broker par `kafka-exporter` |
| **Commande passée deux fois = une seule commande** | double-clic sur « Valider la commande », ou rejeu de `POST /api/orders` avec le même `idempotency-key` | la même `orderRef` revient (`ORD-…`), aucune seconde commande en base → `docs/evidence/boutique_commande.txt` |
| **Un client ne lit pas la commande d'un autre** | `curl http://localhost:3000/api/orders/ORD-00010001` sans avoir passé cette commande | `403 Cette commande n'a pas été passée depuis ce navigateur` — la référence n'est pas dans le cookie `httpOnly`, la gateway n'est même pas appelée |
| **Le client suit sa commande** | se connecter, commander, ouvrir `/compte` | la commande en cours est mise en avant avec son **avancement en cinq étapes** ; la liste vient de `GET /v1/orders?customerEmail=...`, filtrée **par le serveur** sur le courriel de la session ([ADR-015](docs/adr/ADR-015-client-de-la-commande-identifie-par-la-session.md)) — le navigateur ne choisit pas de qui il lit les commandes |
| **La saga vue par le client** | commander plus de 200 € depuis la boutique | la page de suivi affiche `PAYMENT_FAILED` avec « vous n'avez pas été débité, le stock réservé a été rendu » (raison `amount_above_limit`) |
| Tests du front | `cd ui/shop && npm test` | `133 tests réussis` (26 suites : panier, idempotence, cookie de lecture, rendu) |
| Tableaux de bord Grafana | <http://localhost:3010> (identifiants dans `secrets/SECRETS.md`) | « Market — santé des services » et « Market — temps réel », **provisionnés** : aucun clic de préparation |
| Intégration continue | push sur GitLab, ou `bash ci/setup.sh && bash ci/build.sh && bash ci/test.sh` | pipeline **CI** vert (base reconstruite depuis zéro) |
| Aucun secret versionné | job *Aucun secret dans le dépôt* de la CI, ou `git ls-files .env secrets/SECRETS.md` | aucune sortie |

Les sorties sont enregistrées dans [`docs/evidence/`](docs/evidence) et publiées comme artefact par la CI :
c'est le **plan B** si une démo live échoue devant le jury.
Les tests de bout en bout et de charge vivent dans [`ci/tests/`](ci/tests) ; les 28 invariants SQL dans
[`data/postgres/tests/verify.sql`](data/postgres/tests/verify.sql).

---

### Rejouer la saga à la main (démo du jury)

```bash
JETON=$(python market.py token admin@market.test)

# 1. commande sous la limite : payée
curl -s -X POST http://localhost:8080/v1/orders \
  -H "Authorization: Bearer $JETON" -H 'content-type: application/json' \
  -H "Idempotency-Key: demo-$RANDOM" \
  -d '{"customerRef":"CUS-0000001","items":[{"productId":1,"quantity":1}]}'

# 2. commande au-dessus de 200 € : paiement refusé ET stock rendu (compensation)
curl -s -X POST http://localhost:8080/v1/orders \
  -H "Authorization: Bearer $JETON" -H 'content-type: application/json' \
  -H "Idempotency-Key: demo-refus-$RANDOM" \
  -d '{"customerRef":"CUS-0000001","items":[{"productId":1,"quantity":3}]}'

# 3. preuve en base : réservations RELEASED, paiement REFUSED, historique des statuts
python market.py psql
```

Le rejeu de la **même** `Idempotency-Key` renvoie la même commande, sans doublon.

> `customerRef` est la voie **technique** (ici, en `curl`). Sur la boutique, personne ne saisit de
> référence : il faut être connecté, et l'API Commandes retrouve ou crée la fiche client à partir du
> courriel de la session ([ADR-015](docs/adr/ADR-015-client-de-la-commande-identifie-par-la-session.md)).

## 11. Dépannage

| Problème | Solution |
|---|---|
| `port is already allocated` (5432) | Un PostgreSQL tourne déjà sur votre machine. Changez `POSTGRES_PORT` (ex. `5433`) dans `secrets/SECRETS.md`, puis `python market.py up` |
| `Cannot connect to the Docker daemon` | Démarrez Docker Desktop et attendez qu'il soit « running » |
| `Lancez 'python market.py env'` | Le fichier `.env` manque : `python market.py env` |
| Un mot de passe modifié n'est pas pris en compte | Normal : les rôles sont créés au 1er démarrage. `python market.py reset` |
| Windows : `bad interpreter` ou `\r: command not found` | Fins de ligne Windows. `git config core.autocrlf false`, puis re-clonez (le `.gitattributes` force LF) |
| Linux : `impossible d'écrire data/seed` | `chmod 777 data/seed` puis `python market.py seed --force` |
| Le seeder dit « Données déjà présentes » | Normal, il ne recharge pas une base déjà remplie. `python market.py seed --force` pour régénérer |
| MongoDB redémarre en boucle : `known incompatibility with this version of MongoDB` | Noyau Linux ≥ 6.19 et image MongoDB trop ancienne ([SERVER-121912](https://jira.mongodb.org/browse/SERVER-121912)). Le compose épingle `mongo:8.0.18`, qui corrige : `docker compose pull mongodb && python market.py up` |
| `MONGO_ROOT_PASSWORD is missing a value` | Votre `secrets/SECRETS.md` date d'avant MongoDB. `python market.py secrets` complète les variables manquantes, puis `python market.py env` |
| Le catalogue MongoDB est vide | `python market.py seed --force` (le fichier `data/seed/catalog_products.json` est produit par le générateur, puis importé dans MongoDB) |
| `401` sur toutes les requêtes | Normal sans jeton : `JETON=$(python market.py token admin@market.test)` puis l'en-tête `Authorization: Bearer $JETON` |
| `429 Too Many Requests` sur la connexion | La gateway limite `/v1/auth/login` à 10/min (anti force brute). Attendre une minute |
| `port is already allocated` (8080, 3001-3005) | Changer `GATEWAY_PORT` ou le `*_PORT` concerné dans `secrets/SECRETS.md`, puis `python market.py env && python market.py up` |
| Un service reste `unhealthy` | `docker compose logs <service>` : il refuse de démarrer si une variable manque ou si son contrat est incomplet (c'est voulu) |
| Repartir de zéro | `python market.py reset` |
