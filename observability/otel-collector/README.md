# Collecteur OpenTelemetry

Point d'entrée **unique** des traces de la plateforme ([ADR-007](../../docs/adr/ADR-007-observabilite-prometheus-grafana.md)).

Aucun service ne connaît Tempo : les six services (5 en Node, le BFF Python) et la gateway envoient
leurs spans en **OTLP/HTTP** à `http://otel-collector:4318`, et le collecteur décide de la suite.
Changer de stockage de traces se fait donc dans [`config.yaml`](config.yaml), pas dans six dépôts de
code.

| Port | Qui l'utilise |
|---|---|
| `4318` | OTLP/HTTP — les services, la gateway, le BFF |
| `4317` | OTLP/gRPC — ouvert, aucun client pour l'instant |
| `8889` | Métriques **dérivées des traces** (connecteur `spanmetrics`), collectées par Prometheus |
| `8888` | Métriques du collecteur lui-même (spans reçus, refusés, non exportés) |

Aucun de ces ports n'est publié sur la machine : tout reste sur le réseau Docker `market-net`.

## Ce que le collecteur ajoute aux métriques

Le connecteur `spanmetrics` compte les appels et mesure leur durée **par service et par opération**,
y compris les appels **de service à service** (commandes → stock, commandes → paiement) que le
`/metrics` d'un service d'entrée ne voit pas. Ces séries s'appellent `traces_span_metrics_calls_total` et
`traces_span_metrics_duration_milliseconds_*` dans Prometheus.

## Vérifier

```bash
python market.py observability --traces
```

La commande passe une vraie commande par la gateway et retrouve sa trace dans Tempo. Elle **échoue**
si la trace ne traverse qu'un seul service : c'est le signe que la propagation du contexte
(`traceparent`) est cassée quelque part.

Pour tout couper sans reconstruire les images : `OTEL_ENABLED=false` dans `.env`, puis
`docker compose up -d`.
