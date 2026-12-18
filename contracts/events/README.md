# Contrats des messages Kafka (JSON Schema)

Un événement est un **contrat partagé** : plusieurs conteneurs le publient, plusieurs le consomment.
Son schéma n'appartient donc à aucun service — il est décrit ici, comme dans un schema registry.
Les topics eux-mêmes (partitions, rétention) sont configurés dans [`data/kafka/`](../../data/kafka),
et le choix du motif de publication est expliqué dans
[ADR-006](../../docs/adr/ADR-006-kafka-outbox-evenements.md).

Règles, dans l'ordre d'importance :

1. **Le contrat est écrit avant le code**, comme pour les API REST et GraphQL.
2. **Aucune donnée personnelle en clair** dans un message : pas d'email, pas de nom, pas de numéro de
   carte. Un identifiant de session est un code aléatoire ; un client est désigné par une référence.
3. Tout message porte l'**enveloppe commune** ([`envelope.json`](envelope.json)). Un consommateur peut
   donc lire `event_type`, `occurred_at` et `event_id` sans connaître la charge utile.
4. Un changement **incompatible** d'une charge utile incrémente `event_version` ici **et** dans
   `EVENT_VERSIONS` du relais (`services/orders-service/src/services/outboxRelay.service.ts`).

## L'enveloppe

| Champ | Rôle |
|---|---|
| `event_id` | Identifiant unique du message. **Clé de déduplication** : la livraison est « au moins une fois ». |
| `event_type` | Type de l'événement ; détermine la forme de `payload`. |
| `event_version` | Version du contrat de ce type. |
| `occurred_at` | Heure de l'événement **métier** (écriture en base), pas de la publication : c'est le temps que Spark utilise pour ses fenêtres et son watermark. |
| `producer` | Conteneur qui a publié. |
| `aggregate_type` / `aggregate_id` | Objet concerné. `aggregate_id` est la **clé de partition Kafka**. |
| `trace_id` | Trace OpenTelemetry, pour relier le message à la requête HTTP d'origine. |
| `payload` | Charge utile propre au type. |

## Les événements

| Fichier | Topic | Clé | Publié par | État |
|---|---|---|---|---|
| [`order_created.json`](order_created.json) | `market.orders.events` | `order_id` | `orders-service` (outbox) | ✅ |
| [`order_paid.json`](order_paid.json) | `market.orders.events` | `order_id` | `orders-service` (outbox) | ✅ |
| [`order_cancelled.json`](order_cancelled.json) | `market.orders.events` | `order_id` | `orders-service` (outbox) | ✅ |
| [`payment_refused.json`](payment_refused.json) | `market.orders.events` | `order_id` | `orders-service` (outbox) | ✅ |
| [`stock_changed.json`](stock_changed.json) | `market.stock.events` | `warehouse_id` | `stock-service` (outbox) | ✅ |
| [`click.json`](click.json) | `market.shop.clicks` | `session_id` | BFF de `ui/shop`, `event-producer` | ⏳ contrat écrit, producteur à faire |

## Comment ces contrats sont vérifiés

Ce ne sont pas des fichiers décoratifs : ils sont **compilés et appliqués** par les tests unitaires des
services qui publient (`test/unit/eventsContract.test.ts` d'`orders-service` et de `stock-service`,
exécutés par la CI au stage « contrats ») —

- chaque schéma compile et son `examples` est valide ;
- chaque schéma refuse un champ inconnu (`unevaluatedProperties: false`) ;
- aucun schéma ne déclare un champ qui ressemble à une donnée personnelle ;
- **ce que le relais publie réellement** est validé contre le schéma du type correspondant ;
- tout `insertEvent()` de la saga doit avoir un contrat, sinon le test échoue.

Un développeur qui ajoute un événement sans écrire son contrat casse donc la CI, pas la démonstration.

| Qui publie | Qui consomme |
|---|---|
| [`services/orders-service/`](../../services/orders-service) (outbox), [`data/streaming/event-producer/`](../../data/streaming/event-producer) | [`data/streaming/spark-jobs/`](../../data/streaming/spark-jobs), [`data/lakehouse/`](../../data/lakehouse) |
