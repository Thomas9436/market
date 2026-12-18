# Architecture Decision Records (ADR)

Un ADR est une fiche d'une page qui explique **un** choix technique : contexte, options (au moins deux),
décision appuyée sur CAP/BASE, conséquences et plan B. Au moins un ADR par volet.

| N° | Décision | Volet | Statut |
|---|---|---|---|
| [ADR-001](ADR-001-postgresql-donnees-transactionnelles.md) | PostgreSQL pour commandes, stock et paiement (1 schéma + 1 rôle par service) | 1 | Acceptée |
| [ADR-002](ADR-002-environnement-local-et-secrets.md) | Docker Compose en local + secrets dans `SECRETS.md` → `.env` | 3 | Acceptée |
| [ADR-003](ADR-003-mongodb-catalogue.md) | MongoDB pour le catalogue produits (GraphQL), `product_id` partagé avec PostgreSQL | 1 | Acceptée |
| [ADR-004](ADR-004-minio-delta-lake-quatre-zones.md) | Data Lake MinIO + Delta Lake, quatre zones aux règles de passage contrôlées | 2 | Acceptée |
| [ADR-005](ADR-005-traefik-gateway.md) | Traefik comme API gateway, ForwardAuth vers `auth-service` (sans Keycloak) | 3 | Acceptée |
| [ADR-006](ADR-006-kafka-outbox-evenements.md) | Kafka (KRaft) comme journal d'événements, publication par le motif outbox | 4 | Acceptée |
| [ADR-007](ADR-007-observabilite-prometheus-grafana.md) | Observabilité : Prometheus + Grafana provisionnés par fichiers, traces OpenTelemetry vers Tempo, suivi du flux Kafka | 3 | Acceptée |
| [ADR-008](ADR-008-nodejs-services.md) | Microservices en Node.js 22 + TypeScript (Fastify), contract-first | 3 | Acceptée |
| [ADR-009](ADR-009-site-ecommerce-nextjs.md) | Site e-commerce en Next.js (BFF), compte technique `svc-shop` : aucun rôle « client » n'existe | 3 | Acceptée |
| [ADR-010](ADR-010-pyspark-pour-le-batch.md) | PySpark pour l'ingestion batch, à la place de Java Spring Batch | 2 | Acceptée |
| [ADR-011](ADR-011-front-unique-boutique-et-dashboard.md) | Un seul front : la boutique porte le dashboard, affiché selon le rôle (complète ADR-009) | transverse | Acceptée |
| [ADR-012](ADR-012-stock-temps-reel-watermark.md) | Stock courant en temps réel : socle batch + flux, watermark `occurred_at`, dédup `event_id` | 4 | Acceptée |
| [ADR-013](ADR-013-releve-horaire-des-commandes.md) | Relevé horaire des commandes : registre dédoublonné plutôt que compteur de fenêtres, rapprochement bloquant avec PostgreSQL | 4 | Acceptée |
| [ADR-014](ADR-014-cas-usage-temps-reel-boutique.md) | Cas d'usage temps réel : fenêtre de session pour le panier abandonné, fenêtre glissante par client pour le pic de fraude | 4 | Acceptée |
| [ADR-015](ADR-015-client-de-la-commande-identifie-par-la-session.md) | Le client d'une commande est identifié par la session : plus aucune référence `CUS-` à saisir, fiche créée au premier achat | 3 | Acceptée |
| [ADR-016](ADR-016-chiffres-du-jour-en-temps-reel.md) | Chiffres du jour en temps réel : socle batch ∪ flux `order_paid`, dédoublonnés sur `order_id`, rapprochés de PostgreSQL jour par jour | 4 | Acceptée |


## Modèle

```markdown
# ADR-NNN — Titre de la décision
| Statut | Proposée / Acceptée / Remplacée par ADR-XXX |
## Contexte        (besoin, volumes, vitesse, exactitude, coût)
## Options         (≥ 2, points forts / points faibles)
## Décision        (le choix et pourquoi — CAP/BASE)
## Conséquences    (apports, coûts, risques, plan B)
```
