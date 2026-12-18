# Kafka — journal des événements de Market (volet 4)

Apache Kafka **3.9 en mode KRaft** (sans ZooKeeper), un seul broker : c'est une plateforme locale.
Le choix du motif de publication et des clés de partition est expliqué dans
[ADR-006](../../docs/adr/ADR-006-kafka-outbox-evenements.md).

Les **schémas des messages** ne sont pas ici mais dans [`../../contracts/events/`](../../contracts/events)
(JSON Schema) : un événement est un contrat partagé entre plusieurs conteneurs. Ce dossier ne contient
que la configuration du broker.

## Fichiers

| Fichier | Rôle |
|---|---|
| [`topics.conf`](topics.conf) | Déclaration des topics : nom, partitions, rétention. **Source unique.** |
| [`init.sh`](init.sh) | Crée les topics (idempotent) et réaligne la rétention. Exécuté par le conteneur `kafka-init`. |

Les topics ne sont **pas** créés automatiquement (`KAFKA_AUTO_CREATE_TOPICS_ENABLE: "false"`) : une
faute de frappe dans un nom de topic doit échouer, pas créer un topic fantôme à côté du vrai.

## Les topics

| Topic | Clé de partition | Partitions | Rétention | Qui publie | Qui consomme |
|---|---|---|---|---|---|
| `market.orders.events` | `order_id` | 3 | 7 jours | `orders-service` (relais de `orders.outbox`) | jobs Spark « chiffres du jour », zone `raw` |
| `market.stock.events` | `warehouse_id` | 6 | 7 jours | `stock-service` *(à venir)* | alerte rupture proche, taux de remplissage |
| `market.shop.clicks` | `session_id` | 3 | 1 jour | BFF de `ui/shop` et `event-producer` *(à venir)* | panier abandonné, pic de trafic |

Kafka ne garantit l'ordre **qu'au sein d'une partition** : la clé est donc choisie sur ce qui doit
rester ordonné. Tous les événements d'une commande vont dans la même partition, donc `order_created`
arrive toujours avant `order_paid`. Les six partitions de `market.stock.events` correspondent aux six
entrepôts : le calcul du taux de remplissage se répartit, et l'historique d'un entrepôt reste ordonné.

## Commandes

```bash
python market.py kafka                      # démarre le broker et crée les topics
python market.py events                     # 10 premiers messages de market.orders.events
python market.py events market.shop.clicks 5
python market.py outbox-demo                # preuve : broker arrêté -> rien de perdu
```

Le broker n'est **pas** exposé sur la machine hôte : il n'est joignable que depuis le réseau Docker
`market-net`, comme les bases. Pour l'inspecter, on passe par les commandes ci-dessus.

## Modifier un topic

1. éditer `topics.conf` ;
2. `python market.py kafka` — la rétention est réalignée, les messages déjà écrits sont conservés.

Changer le **nombre de partitions** d'un topic existant demande en revanche de le recréer : les clés
seraient redistribuées et l'ordre déjà établi serait rompu. En local, le plus simple est
`docker compose down -v` puis `python market.py up`.

## Suivre le flux (volet 4 : messages/s, lag, erreurs)

Un conteneur `kafka-exporter` lit le broker en **lecture seule** et publie ses chiffres à Prometheus
(cible `kafka`, voir [`observability/prometheus/`](../../observability/prometheus/README.md)). Le
tableau de bord Grafana **« Market — traces et flux Kafka »** les affiche :

| Ce qu'on veut voir | Où ça se lit |
|---|---|
| messages/s par topic | progression de `kafka_topic_partition_current_offset` |
| retard d'un groupe de consommateurs | `kafka_consumergroup_lag` (alerte au-delà de 500 pendant 3 min) |
| erreurs de publication | `outbox_publish_errors_total`, côté services |

**Les jobs Spark Structured Streaming n'apparaissent pas dans `kafka_consumergroup_lag`** : ils
gardent leurs offsets dans leur **checkpoint**, pas au broker — c'est exactement ce qui leur permet
de reprendre sans doublon après un arrêt ([ADR-012](../../docs/adr/ADR-012-stock-temps-reel-watermark.md)).
Leur retard d'ingestion est donc mesuré par le job lui-même et imprimé par
`python market.py stream-stock` (« retard d'ingestion : N message(s) »).
