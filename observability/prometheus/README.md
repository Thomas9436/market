# Prometheus — ce que la plateforme mesure

Collecte les `/metrics` de tous les services et évalue les règles d'alerte. Tout est **déclaré en
fichiers versionnés** : aucune cible n'est ajoutée à la main ([ADR-007](../../docs/adr/ADR-007-observabilite-prometheus-grafana.md)).

- **Technologie :** Prometheus 3.1 (conteneur `market-prometheus`, `http://localhost:9090`)
- **Étape du projet :** 7

| Fichier | Contenu |
|---|---|
| [`prometheus.yml`](prometheus.yml) | Les 11 cibles : 5 services Node, le BFF Python, la gateway, Prometheus, l'exportateur Kafka, le collecteur OpenTelemetry et ses métriques tirées des traces |
| [`rules/market.yml`](rules/market.yml) | 10 règles d'alerte |

Les cibles sont des **noms de conteneurs** sur le réseau `market-net` (`orders-service:3000`), jamais
des ports publiés : les `/metrics` ne sortent pas du réseau Docker et ne sont pas routés par la
gateway.

## Les règles d'alerte

| Règle | Se déclenche quand | À regarder ensuite |
|---|---|---|
| `ServiceInjoignable` | plus aucune collecte pendant 1 min | `docker compose ps`, puis les logs du service |
| `TauxErreurEleve` | > 5 % de 5xx sur 5 min | les dépendances du service, puis PostgreSQL |
| `LatenceDegradee` | p95 > 1 s pendant 5 min | `dependency_calls_total`, la base |
| `CircuitOuvert` | un circuit breaker reste ouvert 30 s | attendu pendant la démo de résilience, anormal sinon |
| `OutboxEnRetard` | plus de 50 événements non publiés pendant 2 min | Kafka injoignable ou relais arrêté — rien n'est perdu, le dashboard prend du retard |
| `PublicationKafkaEnEchec` | > 3 échecs de publication en 5 min | `docker compose logs kafka` |
| `ConsommateurKafkaEnRetard` | un groupe a plus de 500 messages de retard pendant 3 min | le consommateur tourne-t-il, et à quelle vitesse traite-t-il un message |
| `PartitionKafkaSansChef` | une partition n'a pas son chef préféré pendant 5 min | en mono-broker, signale un redémarrage récent du broker |
| `ReleveDeFluxPerime` | un relevé de flux a plus d'1 h | le job Spark correspondant est arrêté : `python market.py stream-stock` / `stream-orders` / `stream-clics` |
| `ReleveBatchPerime` | le relevé du batch a plus de 24 h | `python market.py lake-run` n'a pas tourné |

## Vérifier

```bash
python market.py observability            # cibles, règles, chiffres -> docs/evidence/observabilite.txt
python market.py observability --alerte   # coupe un service et ATTEND que l'alerte se déclenche
```

La seconde commande fait passer `ServiceInjoignable` par `inactive` → `pending` → `firing` en une
minute et demie, puis relance le service : la règle n'est pas seulement écrite, elle est vue à l'œuvre.

## Métriques propres au projet (en plus des métriques HTTP)

| Métrique | Exposée par | Ce qu'elle montre |
|---|---|---|
| `order_saga_outcomes_total` | orders-service | issues de la saga (payée, paiement refusé…) |
| `circuit_breaker_state` | services appelants | 0 fermé · 1 ouvert · 2 semi-ouvert |
| `dependency_calls_total` | services appelants | appels sortants et leur résultat |
| `auth_denied_total` | tous, BFF compris | refus 401/403, mêmes refus que `ops.app_logs` |
| `market_releve_age_seconds` | `dashboard-api` | âge du relevé servi, d'après son `generated_at` : un job de flux arrêté ne provoque aucune erreur HTTP, seule cette jauge le dit |
| `outbox_events_published_total`, `outbox_pending_events`, `outbox_publish_errors_total`, `outbox_relay_duration_seconds` | orders-service, stock-service | santé du relais vers Kafka (volet 4) |
| `kafka_topic_partition_current_offset`, `kafka_consumergroup_lag` | `kafka-exporter` | débit par topic et retard des consommateurs (volet 4) |
| `traces_span_metrics_calls_total`, `traces_span_metrics_duration_milliseconds_*` | `otel-collector` | appels et durées **tirés des traces**, appels de service à service compris |
