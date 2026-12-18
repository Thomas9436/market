# Jobs Spark Structured Streaming (volet 4)

Ces jobs lisent les topics Kafka décrits dans [`contracts/events/`](../../../contracts/events) et
configurés dans [`data/kafka/`](../../kafka), et écrivent dans le Lakehouse (MinIO + Delta).

- **Technologie :** PySpark Structured Streaming (image `data/spark/Dockerfile`, Spark 3.5.8)
- **Étape du projet :** 5 (voir le README principal, section « Où en est le projet »)

## Forme des messages lus

Tous les messages portent l'**enveloppe commune**
([`contracts/events/envelope.json`](../../../contracts/events/envelope.json)). Trois champs comptent
pour ces jobs :

| Champ de l'enveloppe | Usage dans les jobs |
|---|---|
| `aggregate_id` | identifiant de l'objet — pour `market.orders.events`, l'`order_id`. C'est aussi la clé de partition Kafka, donc les événements d'une même commande restent ordonnés. |
| `occurred_at` | **temps de l'événement** : heure d'écriture en base, pas de publication. C'est lui qu'il faut utiliser pour les fenêtres et le watermark, sinon un relais en retard décalerait les chiffres du jour. |
| `event_id` | **clé de déduplication.** La publication est « au moins une fois » ([ADR-006](../../../docs/adr/ADR-006-kafka-outbox-evenements.md)) : un consommateur doit tolérer un doublon. |

Il n'y a **pas** de champ `order_id` ni `event_time` au premier niveau du message : c'était la forme
des fixtures de test, remplacée par l'enveloppe réelle.

## Les jobs

| Job | Topic lu | Écrit | Rôle |
|---|---|---|---|
| [`orders_kafka_to_raw.py`](orders_kafka_to_raw.py) | `market.orders.events` | `raw/order-events/` (Delta) | ingestion brute des événements de commande, doublons compris |
| [`orders_stream_overview.py`](orders_stream_overview.py) | *(Delta `raw/order-events/`)* | `staging/orders-live/` → `consumption/overview/orders-hourly/` + `orders-hourly.json` | **watermark + déduplication sur `event_id`** ; relevé horaire de l'onglet Vue d'ensemble, **rapproché de PostgreSQL** |
| [`stock_kafka_to_raw.py`](stock_kafka_to_raw.py) | `market.stock.events` | `raw/stock-events/` (Delta) | ingestion brute des mouvements de stock, doublons compris |
| [`stock_stream_current.py`](stock_stream_current.py) | *(Delta `raw/stock-events/`)* | `staging/stock-live/` → `consumption/inventory-current/` + `consumption/overview/stock-alerts.json` | **watermark + déduplication sur `event_id`** ; taux de remplissage (onglet Logistique) **et alertes rupture / saturation** (onglet Vue d'ensemble) |
| [`clicks_kafka_to_raw.py`](clicks_kafka_to_raw.py) | `market.shop.clicks` | `raw/click-events/` (Delta) + `consumption/overview/stream-health/clics.json` | ingestion brute des clics, doublons compris, **et suivi du flux** |
| [`shop_stream_usecases.py`](shop_stream_usecases.py) | *(Delta `raw/click-events/` et `raw/order-events/`)* | `staging/shop-sessions/` → `consumption/overview/shop-activity.json` | **fenêtre de SESSION + watermark** : panier abandonné ; **fenêtre glissante par client** : pic de fraude |
| [`inventory_kafka_to_raw.py`](inventory_kafka_to_raw.py) · [`inventory_raw_to_staging.py`](inventory_raw_to_staging.py) · [`inventory_quality*.py`](inventory_quality.py) · [`inventory_delta_demo.py`](inventory_delta_demo.py) | topic d'inventaire *(de test)* | zones `raw` → `staging` → `consumption` | exercices de qualité et de time-travel (forme de message simplifiée) |

Les jobs `inventory_*` restent des exercices sur un topic de test (payload `stock`/`capacity`). Le flux
réel des mouvements de stock est celui des deux jobs `stock_*`, alimenté par `stock-service`
(motif outbox, [ADR-006](../../../docs/adr/ADR-006-kafka-outbox-evenements.md)).

## Lancer un job

Prérequis : `python market.py up` (ou au minimum `python market.py minio` et `python market.py kafka`),
et des messages dans le topic — par exemple en passant une commande, puis `python market.py events`
pour vérifier.

```bash
# depuis la racine du dépôt
source <(grep -E "^MINIO_PIPELINE_(USER|PASSWORD)=" .env)

docker compose run --rm --build --no-deps \
  -e AWS_ACCESS_KEY_ID="$MINIO_PIPELINE_USER" \
  -e AWS_SECRET_ACCESS_KEY="$MINIO_PIPELINE_PASSWORD" \
  -v "$PWD/data/streaming/spark-jobs:/work:ro" \
  --entrypoint /opt/spark/bin/spark-submit spark-minio \
  --master "local[2]" \
  /work/orders_kafka_to_raw.py
```

Pas de `--packages` : les connecteurs Kafka, Delta et PostgreSQL sont **intégrés à l'image**
([`data/spark/Dockerfile`](../../spark/Dockerfile)). Rien n'est téléchargé au lancement, le job démarre
en quelques secondes et fonctionne **hors ligne** — une démo live ne peut pas dépendre d'un
téléchargement Maven. Les jobs en `trigger(availableNow=True)` traitent ce qui est
disponible puis s'arrêtent ; avec l'argument `continu`, ils restent en écoute — c'est la forme qui
sert à démontrer un arrêt brutal puis la reprise sur checkpoint.

En pratique, les deux flux ont chacun leur commande, qui enchaîne les deux jobs et écrit sa preuve :

```bash
python market.py stream-stock     # mouvements de stock  -> onglet Logistique
python market.py stream-orders    # commandes par heure  -> onglet Vue d'ensemble
python market.py stream-clics     # clics -> panier abandonné et pic de fraude
```

### En continu (ce qui tourne pendant la démo)

`python market.py up` démarre aussi trois conteneurs **`stream-orders`, `stream-stock`,
`stream-clics`** (profil Compose `live`, `python market.py live` pour les relancer seuls). Chacun
exécute ses deux jobs en mode `continu` (micro-lot toutes les 5 s), tenus par
[`live.py`](live.py) : un job qui tombe est relancé seul, avec une pause qui double de 10 s à 2 min.

- Les jobs d'ingestion republient le **suivi du flux** toutes les 30 s (sur **une** version Delta
  de `raw`, pour que les comptes ne se contredisent pas pendant qu'un lot s'écrit).
- Les jobs en aval republient leur relevé toutes les 60 s même sans nouveau lot : sa date dit « le
  job tourne », et l'alerte Prometheus de relevé périmé ne se déclenche que si le flux est
  vraiment arrêté. Le rapprochement PostgreSQL des commandes est rejoué au même rythme.
- Un **verrou** sérialise micro-lot et republication : les deux écrivent les mêmes fichiers.
- Les commandes `stream-*` ci-dessus mettent le flux continu concerné **en pause** le temps de
  leur passe (même checkpoint : deux requêtes ne doivent jamais le partager), puis le relancent.

- **Chiffres du jour** ([ADR-016](../../../docs/adr/ADR-016-chiffres-du-jour-en-temps-reel.md)) :
  `orders_stream_overview.py` lit aussi `order_paid` (registre `staging/orders-paid-live/`) et
  publie `consumption/overview/orders-daily-live.json` = socle batch `gross-sales-lines` ∪ flux,
  dédoublonnés sur `order_id`, rapprochés de PostgreSQL jour par jour toutes les 5 minutes avec la
  requête du batch (`/sql/gross_sales_postgres.sql`, monté en lecture seule). Le taux de rupture
  vient de `stock-alerts.json`, publié par `stock_stream_current.py`.
- Sans nouveau lot, le battement **redate** le relevé au lieu de le recalculer : sinon il gardait
  le verrou une minute sur deux et retardait les micro-lots.

Preuve du checkpoint par un arrêt brutal : `python market.py live --coupure`
(→ `docs/evidence/checkpoint_coupure.txt`).

## Le flux des commandes (relevé horaire de la Vue d'ensemble)

```
orders-service ──(outbox)──► market.orders.events
                                   │
         orders_kafka_to_raw.py    │  tel que livré, doublons compris, 4 types d'événements
                                   ▼
                          raw/order-events/ (Delta)
                                   │
       orders_stream_overview.py   │  watermark sur occurred_at + dédup event_id
                                   ▼
                    staging/orders-live/ (Delta, registre, MERGE en insertion seule)
                                   │  relevé RECALCULÉ depuis le registre
                                   ▼
          consumption/overview/orders-hourly/ (Delta) + orders-hourly.json
                                   │
                      GET /v1/dashboard/overview/orders
```

**Pourquoi un registre, et pas un compteur par fenêtre ?** Additionner des compteurs n'est pas
rejouable : un lot relu ajouterait ses commandes une seconde fois. Chaque commande est donc insérée
**une seule fois** dans `staging/orders-live/` (MERGE en insertion seule sur `order_id`), et le relevé
horaire est **recalculé** depuis ce registre à chaque passage. Relire tout le topic ne change donc
aucun chiffre : c'est le « exactly-once ou niveau justifié » du sujet — livraison au moins une fois,
écritures idempotentes.

**Le relevé est rapproché de PostgreSQL** par JDBC (rôle de lecture `svc_batch`), heure par heure, sur
l'intervalle réellement couvert par le flux. Un écart sur une **heure révolue** arrête le job : le
dashboard ne doit jamais afficher un compte que la base démentirait. L'**heure en cours**, elle, n'est
affichée qu'à titre informatif — une commande créée pendant que Spark lisait Kafka est déjà en base
sans être encore dans le topic.

## Le flux logistique (mouvements de stock)

```
stock-service ──(outbox)──► market.stock.events
                                   │
          stock_kafka_to_raw.py    │  tel que livré, doublons compris
                                   ▼
                          raw/stock-events/ (Delta)
                                   │
          stock_stream_current.py  │  watermark sur occurred_at + dédup event_id
                                   ▼
                        staging/stock-live/ (Delta, MERGE idempotent)
                                   │  + socle batch curated/postgres/stock/
                                   ▼
                     consumption/inventory-current/ (Parquet)
                                   │
                            GET /v1/dashboard/logistics
```

Trois points à savoir avant de reprendre ce code :

1. **Le flux complète la photo batch, il ne la remplace pas.** Un message `stock_changed` porte l'état
   après mouvement d'un couple (produit, entrepôt) : le flux ne connaît donc que les produits qui ont
   bougé depuis sa mise en route. Le reste du stock vient de `curated/postgres/stock/`, exportée de
   PostgreSQL par `python market.py lake-run`. Sans cette photo, le job s'arrête avec un message clair.
2. **Watermark de 10 minutes sur `occurred_at`** (heure du mouvement en base, pas de la publication).
   Il borne l'état gardé pour la déduplication ; un mouvement livré avec plus de 10 minutes de retard
   est ignoré plutôt que de corriger un chiffre déjà publié. 10 minutes = très au-dessus du relais
   (1 s) et d'un redémarrage de broker.
3. **Déduplication sur `event_id`** (`dropDuplicatesWithinWatermark`), parce que l'outbox livre « au
   moins une fois ». Et même en cas de doublon hors fenêtre, le `MERGE` dans `staging/stock-live/`
   porte une garde (`occurred_at` plus récent, puis offset Kafka) : il est idempotent.

```bash
# 1. le socle batch (une fois)
python market.py lake-run

# 2. les mouvements déjà publiés, puis l'état courant
docker compose run --rm --no-deps ... /work/stock_kafka_to_raw.py
docker compose run --rm --no-deps ... /work/stock_stream_current.py

# 3. l'onglet Logistique répond
JETON=$(python market.py token logistics@market.test)
curl -s -H "Authorization: Bearer $JETON" http://localhost:8080/api/v1/dashboard/logistics
```

Ajoutez `continu` en argument des deux jobs pour les laisser en écoute (démonstration d'un arrêt
brutal puis d'une reprise sur checkpoint).

## Le flux de la boutique (panier abandonné, pic de fraude)

```
ui/shop (BFF)  ──►  market.shop.clicks  ◄──  data/streaming/event-producer/
                            │                 (trafic simulé, graine fixe)
       clicks_kafka_to_raw.py│  tel que livré, doublons compris
                            ▼
                   raw/click-events/ (Delta)
                            │
   shop_stream_usecases.py  │  session_window(20 min) + watermark occurred_at (10 min)
                            ▼
              staging/shop-sessions/ (Delta, MERGE sur session_id)
                            │  relevé RECALCULÉ  (+ raw/order-events/ pour la fraude)
                            ▼
            consumption/overview/shop-activity.json
                            │
                 GET /v1/dashboard/shop-activity
```

**Un panier abandonné est une absence, pas un événement.** Aucun message ne dit « ce visiteur
renonce » : on observe une session qui ajoute au panier puis qui s'arrête. D'où la **fenêtre de
session** — Spark regroupe les clics d'un même `session_id` tant qu'ils sont espacés de moins de
20 minutes, et ferme la fenêtre après 20 minutes d'inactivité. C'est l'**état** du volet 4, et le
**watermark** est ce qui autorise Spark à l'oublier.

Conséquence assumée : une session encore ouverte n'est **pas jugée**. Un visiteur qui vient d'ajouter
au panier est en train d'acheter. Le relevé le dit (`funnel.closedSessions`) au lieu de gonfler le
chiffre, et le taux d'abandon est rapporté aux sessions **avec panier**, jamais à toutes.

**Le pic de fraude** est une **fenêtre glissante** de 15 minutes (pas de 5 min) sur
`raw/order-events/` : au moins 3 paiements refusés pour le **même client**. Un refus isolé est normal
— c'est la règle des 200 € de `payment-service`. Une fenêtre fixe ne verrait pas une rafale à cheval
sur deux fenêtres. Les refus ne portent pas le client (contrat `payment_refused`) : il est retrouvé en
joignant `order_created` sur `order_id`.

Démonstration de bout en bout, toute en données réelles ou prédites :

```bash
python market.py clics            # trafic simulé : il ANNONCE le nombre d'abandons à retrouver
python market.py fraude 4         # 4 vraies commandes > 200 € pour le même client -> 4 refus
python market.py stream-orders    # les refus entrent dans raw/order-events/
python market.py stream-clics     # les deux cas d'usage sont calculés et publiés

JETON=$(python market.py token analyst@market.test)
curl -s -H "Authorization: Bearer $JETON" http://localhost:8080/api/v1/dashboard/shop-activity
curl -s -H "Authorization: Bearer $JETON" http://localhost:8080/api/v1/dashboard/stream
```

Le simulateur applique **lui-même** la règle de fermeture de Spark et annonce le nombre d'abandons
qu'il vient de créer : le job doit retrouver exactement ce chiffre. Un simulateur qui ne prédit rien
ne prouve rien. Voir [ADR-014](../../../docs/adr/ADR-014-cas-usage-temps-reel-boutique.md).

## Suivi du flux (messages/s, retard, erreurs)

Les **trois** jobs d'ingestion publient `consumption/overview/stream-health/<flux>.json`, servi par
`GET /v1/dashboard/stream` : messages publiés, `event_id` distincts ingérés, doublons conservés,
retard, débit sur la **dernière minute d'activité du topic** et messages hors contrat.

Un fichier par flux, et non un fichier commun : trois jobs écrivent, et deux écritures concurrentes
sur le même objet en écraseraient une. Le retard ne peut pas venir de `kafka-exporter` : les jobs
Spark gardent leurs offsets dans leur **checkpoint**, pas dans un groupe de consommateurs.

## Reste à faire

- **Affichage des quatre cas d'usage dans l'écran** : les relevés sont servis par le BFF
  (`/v1/dashboard/alerts`, `/v1/dashboard/shop-activity`, `/v1/dashboard/stream`) ; il reste à les
  câbler dans les onglets de `ui/shop/`.
- **Mode `continu` en démonstration** : les trois flux savent rester en écoute
  (`trigger(processingTime)`), la démonstration d'un arrêt brutal puis d'une reprise sur checkpoint se
  fait à la main pour l'instant.

> Si vous avez joué les anciens brouillons (`overview_orders_*`), leurs tables de test traînent
> peut-être dans MinIO. Elles ne sont plus déclarées au catalogue, donc `python market.py catalog` les
> signalera : `mc rm -r --force lake/curated/overview/tests lake/consumption/overview/tests`.
