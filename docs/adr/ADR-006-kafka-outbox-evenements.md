# ADR-006 — Kafka (KRaft) comme journal d'événements, publication par le motif outbox

- **Statut :** acceptée
- **Date :** 2026-12-07
- **Volet :** 4 (temps réel)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-001](ADR-001-postgresql-donnees-transactionnelles.md) (transactions PostgreSQL),
  [ADR-008](ADR-008-nodejs-services.md) (services Node/TypeScript),
  ADR-004 (Data Lake, à venir : les mêmes topics alimentent la zone `raw`)

## Contexte

Le sujet impose Kafka pour le temps réel, et un affichage qui vient de **vrais** flux : commandes par
heure, rupture proche, pic de fraude, panier abandonné. Spark Structured Streaming lit ces topics et
alimente l'onglet Vue d'ensemble.

Le problème n'est pas Kafka lui-même, c'est le **raccord** entre la base et le journal. Une commande
est écrite dans PostgreSQL dans une transaction ; l'événement correspondant doit être publié sur
Kafka. Or les deux ne partagent pas la même transaction : il n'existe pas de « commit » commun à
PostgreSQL et à Kafka. Deux pannes sont donc possibles, et elles sont de gravité très différente :

- publier sans avoir enregistré : le dashboard annonce une commande qui n'existe pas ;
- enregistrer sans publier : la commande existe, le dashboard l'ignore.

Il faut aussi que les événements d'**une même commande** arrivent dans l'ordre (`order_created` avant
`order_paid`), sans quoi un calcul d'état par commande devient faux.

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| **Outbox transactionnelle + relais** (retenue) | L'événement est écrit dans la **même transaction** que la commande (table `orders.outbox`) : commande annulée = aucun événement, et inversement. Une panne de Kafka n'empêche pas de vendre. Rien n'est perdu : les événements s'accumulent et partent au retour du broker | Une table et une boucle de relais à écrire et à surveiller ; livraison « au moins une fois », donc le consommateur doit déduplier |
| Publication directe dans le code de la saga (`send()` après le `COMMIT`) | Aucune table, aucun relais, quelques lignes | Si le processus meurt entre le `COMMIT` et le `send()`, l'événement est **perdu définitivement** et rien ne le signale. Si Kafka est lent, la réponse HTTP au client ralentit ; si Kafka est en panne, la vente échoue |
| Debezium / capture des journaux de réplication (CDC) | Rien à écrire dans l'application, capture tout changement | Une brique de plus (connecteur + Kafka Connect), des droits de réplication sur PostgreSQL, et surtout des événements **techniques** (lignes de tables) là où le dashboard a besoin d'événements **métier** ; disproportionné pour un projet local |
| RabbitMQ à la place de Kafka | File simple, accusés de réception par message | Ce n'est pas un journal : on ne rejoue pas l'historique, donc pas de reprise d'un job Spark depuis le début, et le volet 2 (ingestion vers la zone `raw`) perdrait sa source rejouable. Le sujet impose Kafka ; RabbitMQ reste prévu en complément pour les tâches à exécuter une fois |

## Décision

**Kafka en mode KRaft** (un broker, sans ZooKeeper), **topics créés de façon déclarative** depuis
[`data/kafka/topics.conf`](../../data/kafka/topics.conf), et publication par le **motif outbox** :
`orders-service` écrit l'événement dans `orders.outbox` dans la transaction métier, puis une boucle de
relais le publie et le marque `published_at`.

**Trois topics**, par famille d'événements et non par type, pour garder l'ordre au sein d'un même objet :

| Topic | Clé de partition | Partitions | Rétention | Événements |
|---|---|---|---|---|
| `market.orders.events` | `order_id` | 3 | 7 jours | `order_created`, `order_paid`, `order_cancelled`, `payment_refused` |
| `market.stock.events` | `warehouse_id` | 6 | 7 jours | `stock_changed` |
| `market.shop.clicks` | `session_id` | 3 | 1 jour | `click` |

Kafka ne garantit l'ordre **qu'à l'intérieur d'une partition**. La clé de partition est donc choisie
sur ce qui doit rester ordonné : tous les événements d'une commande dans la même partition, tous ceux
d'un entrepôt dans la même partition (ce qui répartit en plus le calcul du taux de remplissage sur les
six entrepôts), tout le parcours d'un visiteur dans la même partition (condition pour détecter un
panier abandonné).

### Garantie de livraison : « au moins une fois », assumée

Le relais verrouille un lot (`FOR UPDATE SKIP LOCKED`), publie, puis marque les lignes publiées **dans
la même transaction**. Les cas de panne :

- publication en échec → transaction annulée, `published_at` reste `NULL`, nouvel essai au tour suivant ;
- `COMMIT` en échec après une publication réussie → l'événement sera **republié**.

Donc : **jamais de perte, un doublon possible**. C'est le compromis volontaire — perdre une commande
est pire que la compter deux fois — et il est rattrapable côté consommateur, alors que l'inverse ne
l'est pas. Chaque message porte `event_id` (dans l'enveloppe **et** dans les en-têtes Kafka) ; le
consommateur déduplique dessus. Le producteur est configuré `idempotent: true` avec `acks: -1`, ce qui
élimine déjà les doublons dus aux nouveaux essais réseau à l'intérieur d'un même envoi.

En langage CAP/BASE : la base reste en **cohérence forte** (le C de CAP, ADR-001) ; le journal et tout
ce qui en découle — dashboard, Data Lake — sont en **cohérence à terme** (BASE), avec un retard d'une
seconde en marche normale (intervalle du relais) et le temps de la panne sinon.

### Ordre de publication

L'outbox porte une colonne `seq` (`BIGSERIAL`) et le relais lit `ORDER BY seq`. `created_at` ne
suffisait pas : deux événements écrits dans la même transaction portent le **même** `now()`, et
l'ordre de publication devenait arbitraire — défaut trouvé par un test, pas en démonstration.

## Conséquences

**Ce que ça apporte**

- Aucune vente perdue quand Kafka tombe : la commande est acceptée (HTTP 201), l'événement attend.
  Preuve reproductible : `python market.py outbox-demo` → [`docs/evidence/kafka_outbox.txt`](../evidence/kafka_outbox.txt).
- Les événements sont des faits **métier**, versionnés par contrat
  ([`contracts/events/`](../../contracts/events)), et un test de la CI refuse qu'un service publie un
  message hors contrat.
- `occurred_at` porte l'heure de l'**écriture en base**, pas de la publication : un relais en retard
  ne décale pas les fenêtres Spark ni les chiffres du jour.
- Le journal est sur un volume Docker : les messages survivent à un `down`/`up`, donc on peut rejouer.

**Ce que ça coûte**

- Une table, une boucle, et une métrique à surveiller : `outbox_pending_events`. Si elle monte sans
  redescendre, le broker est injoignable ou le relais est arrêté — c'est l'alerte à mettre dans Grafana.
- Les consommateurs **doivent** déduplier sur `event_id`. C'est une contrainte imposée aux jobs Spark,
  à écrire noir sur blanc dans leur code.
- Un seul broker : facteurs de réplication à 1, donc aucune tolérance à la panne du broker lui-même.
  Assumé, c'est une plateforme locale ; en production il en faudrait trois (`min.insync.replicas=2`).

**Risques et plan B**

- *Le relais prend du retard sous forte charge* : `OUTBOX_RELAY_BATCH_SIZE` et
  `OUTBOX_RELAY_INTERVAL_MS` sont réglables sans redéploiement. Plan B : plusieurs conteneurs
  `orders-service` — `SKIP LOCKED` fait que chacun prend des lots différents, sans double publication.
- *L'outbox grossit* : les lignes publiées ne sont pas purgées aujourd'hui. À ajouter au batch, comme
  `ops.purge_logs()`.
- *Exactly-once de bout en bout* : il n'est **pas** fourni par le producteur. Il est obtenu côté Spark
  par le couple checkpoint + écriture idempotente (fusion Delta sur `event_id`), ce qui relève du job
  de streaming et sera documenté avec lui.
