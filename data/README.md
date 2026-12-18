# `data/` — données, temps réel et Lakehouse (volets 1, 2 et 4)

Tout ce qui stocke, transporte ou transforme les données, plus l'API qui les sert au dashboard.

## Bases de données

| Dossier | Conteneur | Contenu du dossier |
|---|---|---|
| [`postgres/`](postgres) ✅ | `postgres:16-alpine` | `init/` (5 schémas, rôles, droits, partitions — rejoué au premier démarrage du volume), `sql/` (démo EXPLAIN), `scripts/` (sauvegarde + restauration testée), [`tests/verify.sql`](postgres/tests/verify.sql) (**25 invariants**) |
| [`mongodb/`](mongodb) | `mongo:7` | Init de `catalog.products` : validation JSON Schema, index texte, import de `seed/` |
| [`pgadmin/`](pgadmin) | `dpage/pgadmin4:8` | Outil d'inspection, à la demande (`python market.py tools`) |

## Temps réel (volet 4)

| Dossier | Rôle |
|---|---|
| [`kafka/`](kafka) | Topics (partitions, rétention), mode KRaft. Les **schémas** des messages sont dans [`../contracts/events/`](../contracts/events) |
| [`streaming/event-producer/`](streaming/event-producer) | Produit clics, paniers et commandes en continu vers Kafka (débit réglable : simuler un pic) |
| [`streaming/spark-jobs/`](streaming/spark-jobs) | Spark Structured Streaming : fenêtres, watermark, **checkpoint**, exactly-once, alertes (rupture, fraude, panier abandonné) |
| [`spark/`](spark) | Config du cluster Spark local, connecteurs Delta et Kafka |
| [`rabbitmq/`](rabbitmq) *(bonus)* | Files de tâches avec retry et dead-letter (Kafka = événements rejouables ; RabbitMQ = travail à faire une fois) |

## Data Lake / Lakehouse (volet 2)

| Dossier | Rôle |
|---|---|
| [`minio/`](minio) | Buckets **raw / staging / curated / consumption** + politiques (S3 local, pas un dossier local) |
| [`lakehouse/jobs/`](lakehouse/jobs) | Passage raw → staging (**pseudonymisation de l'email**) → curated → consumption ; taux de remplissage des entrepôts |
| [`lakehouse/quality/`](lakehouse/quality) | Contrôles automatiques (vides, doublons, aberrations), quarantaine des lignes en erreur, rapport |
| [`lakehouse/catalog/`](lakehouse/catalog) | Catalogue de données : origine, responsable, date de mise à jour |
| [`batch/spark/`](batch/spark) | Import batch PySpark JDBC : PostgreSQL → Delta dans la zone raw (rôle `svc_batch`) |
| [`batch/spring-batch/`](batch/spring-batch) | Notes de conception du batch Java Spring |

## Service et données de démonstration

| Dossier | Rôle |
|---|---|
| [`dashboard-api/`](dashboard-api) | **BFF** du dashboard : agrège les résultats Spark et les API, **filtre selon le rôle côté serveur**. Contrat : `../contracts/openapi/dashboard.v1.yaml` |
| [`generator/`](generator) ✅ | Conteneur **one-shot** `seeder` : historique de démonstration (graine fixe `42` → mêmes données pour toute l'équipe) |
| [`seed/`](seed) | Fichier généré partagé PostgreSQL ↔ MongoDB (`catalog_products.json`). **Contenu ignoré par Git**, reproductible avec `python market.py seed` |

Les données du Data Lake vivent dans MinIO, pas dans le dépôt. Prix **en centimes** (entiers) dans les deux
bases ; `product_id`, `order_id` et `warehouse_id` sont des **liens logiques** entre services (aucune clé
étrangère inter-services), vérifiés par le code via les API.
