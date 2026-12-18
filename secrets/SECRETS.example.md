# Secrets du projet Market — MODÈLE

> **Ce fichier est un modèle, il est versionné. Il ne contient AUCUN vrai mot de passe.**
>
> Le vrai fichier est `secrets/SECRETS.md`. Il est **ignoré par Git** (`.gitignore`).
> Il est créé automatiquement par `python market.py secrets` (mots de passe aléatoires),
> puis converti en `.env` (lui aussi ignoré par Git) que lisent Docker Compose, les services
> Python et le batch Java Spring (`spring.config.import=optional:file:.env[.properties]`).
>
> Règles :
> - une ligne du tableau = une variable d'environnement ;
> - la valeur `__GENERATE__` est remplacée par un mot de passe aléatoire de 24 caractères ;
> - aucune valeur ne doit contenir `|`, d'espace ni de guillemet ;
> - pour changer un mot de passe PostgreSQL : modifier `SECRETS.md`, relancer `python market.py env`,
>   puis `python market.py reset` (efface tous les volumes locaux).
> - pour changer un mot de passe MinIO : modifier `SECRETS.md`, puis relancer `python market.py minio`.

## PostgreSQL — administrateur (migrations, seed, sauvegardes)

| Variable | Valeur | Utilisé par |
|---|---|---|
| POSTGRES_USER | market_admin | Conteneur postgres, seeder, scripts de sauvegarde |
| POSTGRES_PASSWORD | __GENERATE__ | Idem |
| POSTGRES_DB | market | Base applicative |

## PostgreSQL — un rôle par microservice (volet 1 : un schéma + un rôle par service)

| Variable | Valeur | Utilisé par |
|---|---|---|
| PG_SVC_ORDERS_PASSWORD | __GENERATE__ | Service Commandes (schéma `orders`) |
| PG_SVC_INVENTORY_PASSWORD | __GENERATE__ | Service Stock (schéma `inventory`) |
| PG_SVC_PAYMENTS_PASSWORD | __GENERATE__ | Service Paiement (schéma `payments`) |
| PG_SVC_AUTH_PASSWORD | __GENERATE__ | Service Auth — bonus (schéma `auth`) |
| PG_SVC_CATALOG_PASSWORD | __GENERATE__ | Service Catalogue — journal des refus 401/403 uniquement (`ops.app_logs`) |
| PG_SVC_BATCH_PASSWORD | __GENERATE__ | Batch Java Spring (lecture pour export Lake + purge des logs) |
| PG_SVC_DASHBOARD_PASSWORD | __GENERATE__ | API Dashboard — journal des refus 401/403 uniquement (`ops.app_logs`) |
| PG_GRAFANA_READER_PASSWORD | __GENERATE__ | Grafana (lecture du schéma `ops`) |
| PG_MONITORING_PASSWORD | __GENERATE__ | postgres-exporter (Prometheus) |

## MongoDB — catalogue produits (volet 1, ADR-003)

Le compte `root` sert à l'administration et au chargement du catalogue ; `catalog-service` se connecte
avec `svc_catalog`, qui ne peut lire et écrire **que** la base `catalog` (moindre privilège, comme les
rôles PostgreSQL).

| Variable | Valeur | Utilisé par |
|---|---|---|
| MONGO_ROOT_USER | market_admin | Conteneur mongodb (administration), mongo-express, `market.py seed` |
| MONGO_ROOT_PASSWORD | __GENERATE__ | Idem |
| MONGO_SVC_CATALOG_PASSWORD | __GENERATE__ | `catalog-service` (`readWrite` sur la base `catalog`) |

## Comptes de démonstration (écran de connexion du dashboard)

| Variable | Valeur | Utilisé par |
|---|---|---|
| DEMO_ADMIN_PASSWORD | __GENERATE__ | admin@market.test |
| DEMO_CATALOG_PASSWORD | __GENERATE__ | catalog@market.test |
| DEMO_ANALYST_PASSWORD | __GENERATE__ | analyst@market.test, lea.martin@market.test |
| DEMO_LOGISTICS_PASSWORD | __GENERATE__ | logistics@market.test, ops.lead@market.test |

## Comptes techniques entre services (rôle applicatif `service_account`)

| Variable | Valeur | Utilisé par |
|---|---|---|
| SVC_ORDERS_CLIENT_SECRET | __GENERATE__ | Commandes → Stock, Paiement, Catalogue |
| SVC_CATALOG_CLIENT_SECRET | __GENERATE__ | Catalogue → Stock (création / suppression d'une ligne de stock) |
| SVC_STREAMING_CLIENT_SECRET | __GENERATE__ | Job Spark → API Stock |
| SVC_SHOP_CLIENT_SECRET | __GENERATE__ | Site e-commerce (ui/shop) → gateway : catalogue et commandes |

## Outils

| Variable | Valeur | Utilisé par |
|---|---|---|
| PGADMIN_DEFAULT_EMAIL | admin@market.test | pgAdmin (profil `tools`) |
| PGADMIN_DEFAULT_PASSWORD | __GENERATE__ | pgAdmin |
| MONGO_EXPRESS_USER | market | mongo-express (profil `tools`) |
| MONGO_EXPRESS_PASSWORD | __GENERATE__ | mongo-express |

## Observabilité

| Variable | Valeur | Utilisé par |
|---|---|---|
| GRAFANA_ADMIN_USER | market_grafana_admin | Connexion à Grafana |
| GRAFANA_ADMIN_PASSWORD | __GENERATE__ | Connexion à Grafana |

## MinIO — stockage objet du Lakehouse

| Variable | Valeur | Utilisé par |
|---|---|---|
| MINIO_ROOT_USER | market_minio_admin | Console et initialisation |
| MINIO_ROOT_PASSWORD | __GENERATE__ | Console et initialisation |
| MINIO_PIPELINE_USER | market_pipeline | Jobs d'ingestion et Spark |
| MINIO_PIPELINE_PASSWORD | __GENERATE__ | Jobs d'ingestion et Spark |
| MINIO_API_PORT | 9000 | Port S3 exposé sur votre machine |
| MINIO_CONSOLE_PORT | 9001 | Port de la console sur votre machine |
| CUSTOMER_EMAIL_SALT | __GENERATE__ | Pseudonymisation du courriel client par Spark |

## Paramètres non secrets (modifiables)

| Variable | Valeur | Utilisé par |
|---|---|---|
| POSTGRES_PORT | 5432 | Port exposé sur votre machine (changer si 5432 est déjà pris) |
| PGADMIN_PORT | 5050 | Port de pgAdmin |
| MONGO_PORT | 27017 | Port MongoDB exposé sur votre machine |
| MONGO_DB | catalog | Base du catalogue produits |
| MONGO_EXPRESS_PORT | 8082 | Port de mongo-express |
| GATEWAY_PORT | 8080 | **Entrée unique de la plateforme** (Traefik) : les interfaces n'appellent que ce port |
| GATEWAY_ADMIN_PORT | 8090 | Tableau de bord Traefik (local uniquement) |
| AUTH_PORT | 3001 | Port direct d'`auth-service` (débogage, Swagger) |
| ORDERS_PORT | 3002 | Port direct d'`orders-service` |
| STOCK_PORT | 3003 | Port direct de `stock-service` |
| CATALOG_PORT | 3004 | Port direct de `catalog-service` (GraphQL sur `/graphql`) |
| PAYMENT_PORT | 3005 | Port direct de `payment-service` |
| SHOP_PORT | 3000 | Site e-commerce client (`ui/shop`) — n'appelle que la gateway |
| API_EXPOSE_DOCS | true | Pages Swagger des services (`/docs`) — à passer à `false` hors poste local |
| PROMETHEUS_PORT | 9090 | Prometheus (local uniquement) |
| GRAFANA_PORT | 3010 | Grafana (local uniquement) |
| OTEL_ENABLED | true | Traces OpenTelemetry des services vers le collecteur (`false` pour les couper sans rebuild) |
| SEED_RANDOM_SEED | 42 | Générateur : même graine = mêmes données |
| SEED_DAYS | 180 | Générateur : profondeur d'historique (jours) |
| SEED_ORDERS | 120000 | Générateur : nombre de commandes |
| SEED_CUSTOMERS | 20000 | Générateur : nombre de clients |
| SEED_PRODUCTS | 300 | Générateur : nombre de produits (catalogue partagé avec MongoDB) |
| LOG_RETENTION_DAYS | 14 | Purge des logs applicatifs (schéma `ops`) |

## Clés de signature des JWT (hors tableau : ce sont des fichiers)

`auth-service` signe les jetons en **RS256**. La paire de clés n'est pas une variable mais deux fichiers,
créés par `python market.py jwt-keys` (appelé aussi par `secrets` et `env`) :

| Fichier | Contenu | Qui le lit |
|---|---|---|
| `secrets/jwt/jwt-private.pem` | Clé **privée** (chmod 600) | `auth-service` uniquement, monté en lecture seule |
| `secrets/jwt/jwt-public.pem` | Clé **publique** | `auth-service`, qui la publie sur `/.well-known/jwks.json` |

Les deux fichiers sont **ignorés par Git** (`/secrets/*`). Les autres services n'ont besoin d'aucune clé :
ils récupèrent la clé publique auprès d'`auth-service` (variable `JWKS_URL`).

Pour changer de clé : supprimer `secrets/jwt/`, relancer `python market.py jwt-keys`, puis redémarrer
`auth-service`. Les jetons déjà émis deviennent invalides (15 minutes au maximum).
