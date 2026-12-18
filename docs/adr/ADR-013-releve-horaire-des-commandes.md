# ADR-013 — Relevé horaire des commandes : registre dédoublonné plutôt que compteur de fenêtres, et rapprochement avec PostgreSQL

- **Statut :** acceptée
- **Date :** 2026-12-10
- **Volet :** 4 (temps réel), avec un pied dans le volet 2 (Lakehouse)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-006](ADR-006-kafka-outbox-evenements.md) (outbox, livraison « au moins une fois »),
  [ADR-004](ADR-004-minio-delta-lake-quatre-zones.md) (les quatre zones),
  [ADR-012](ADR-012-stock-temps-reel-watermark.md) (mêmes principes, appliqués au stock)

## Contexte

L'onglet **Vue d'ensemble** affiche les **commandes par heure** du jour
(`GET /v1/dashboard/overview/orders`). Le jury vérifie deux choses : que le chiffre vient d'un vrai
flux Kafka, et qu'il **dit la vérité** — c'est-à-dire qu'il ne diverge pas de la base de données qui,
elle, fait foi.

`orders-service` publie `order_created` sur `market.orders.events` par motif outbox, **dans la
transaction** qui crée la commande (ADR-006) : il n'y a donc pas de commande sans événement. Mais la
publication est **« au moins une fois »** : le même `event_id` peut repartir si le `COMMIT` du relais
échoue après l'envoi.

Trois brouillons de jobs avaient été écrits pendant l'étape 5 (`overview_orders_30s_test.py`,
`overview_orders_time_test.py`, `overview_kafka_read.py`, `overview_orders_hourly.py`). Ils
fonctionnaient, mais écrivaient dans des chemins `.../tests/...`, lisaient parfois un topic de test, et
n'étaient branchés sur aucune commande : le parcours « commande réelle → écran » n'était donc pas
démontrable. Cette ADR fixe la forme définitive.

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| **Registre dédoublonné des commandes, relevé recalculé** (retenue) | Rejouer tout le topic ne change aucun chiffre : l'insertion est la seule écriture possible, et l'agrégat est reconstruit à partir du registre. Le détail par commande reste disponible pour les onglets suivants | Une table d'état de plus (`staging/orders-live/`), et un recalcul complet à chaque micro-lot (quelques milliers de lignes : négligeable) |
| Compteur par fenêtre incrémenté à chaque lot (`append` d'agrégats) | Pas d'état à garder, très peu de données écrites | **Faux dès le premier rejeu** : un lot relu ajouterait ses commandes une seconde fois. Or le volet 4 demande précisément de résister au rejeu |
| `outputMode("complete")` de Spark sur une agrégation fenêtrée | Spark tient l'état et le réécrit entièrement, c'est idiomatique | L'état vit dans le checkpoint, pas dans le lac : il est illisible, impossible à rapprocher de la base, et perdu si l'on efface le checkpoint pour une démonstration de rejeu. Les zones du Lakehouse n'y gagnent rien |
| Requête SQL du dashboard sur `orders.orders` | Exact et trivial | Ce n'est pas du temps réel, et le rôle `svc_dashboard` n'a **aucun** schéma : le BFF ne touche pas la base d'un service (volet 1 et 3) |
| Lire Kafka directement depuis `dashboard-api` | Un composant de moins | Le BFF deviendrait un consommateur avec état, sans checkpoint ni zone `raw` : plus rien de rejouable, et aucune trace de ce que Kafka a livré |

## Décision

Deux jobs, un par zone traversée
([`data/streaming/spark-jobs/`](../../data/streaming/spark-jobs/README.md)), sur le modèle déjà
éprouvé du flux de stock (ADR-012) :

1. **`orders_kafka_to_raw.py`** : `market.orders.events` → `raw/order-events/` (Delta). Il ne juge
   rien et ne déduplique rien — la zone `raw` garde **ce que Kafka a livré**, doublons compris, avec
   partition et offset. Les quatre types d'événements du topic sont conservés (`order_created`,
   `order_paid`, `order_cancelled`, `payment_refused`) : trier appartient aux zones suivantes.
2. **`orders_stream_overview.py`** : `raw/order-events/` → `staging/orders-live/` →
   `consumption/overview/orders-hourly/` (+ l'objet `orders-hourly.json` servi par le BFF).
   - **watermark de 10 minutes sur `occurred_at`** (heure de la commande en base, pas de publication) :
     l'état retenu est borné, et un relais en retard ne décale pas les fenêtres ;
   - **déduplication sur `event_id`** (`dropDuplicatesWithinWatermark`) ;
   - **MERGE en insertion seule** sur `order_id` dans le registre : `order_created` est immuable, il
     n'y a rien à mettre à jour, et une commande déjà connue n'est jamais recomptée ;
   - **relevé horaire recalculé** depuis le registre à chaque passage, puis écrit en `overwrite`
     (Delta garde l'historique des versions, donc le time-travel reste possible) ;
   - **checkpoint** : relancé après un arrêt brutal, le job reprend là où il s'était arrêté.

**Niveau de garantie annoncé, et pourquoi il suffit.** La chaîne est en « au moins une fois » de bout
en bout (outbox → Kafka → Spark), et toutes les écritures sont **idempotentes** : le résultat observable
est celui d'un exactly-once, sans transaction distribuée. C'est la réponse à l'exigence « exactly-once
(ou niveau justifié) » du volet 4 : nous ne prétendons pas livrer chaque message une seule fois, nous
garantissons que le compter deux fois ne change rien.

### Le relevé est rapproché de PostgreSQL, et l'écart est bloquant

Le job termine par un **rapprochement JDBC** (rôle de lecture `svc_batch`) : pour l'intervalle
réellement couvert par le flux (première et dernière commande vues), il compare heure par heure son
propre compte à `SELECT count(*) FROM orders.orders GROUP BY date_trunc('hour', created_at)`, **dans
les deux sens** — une heure en trop compte autant qu'une heure manquante.

- Un écart sur une **heure révolue** fait **échouer le job** : mieux vaut un écran en 503 qu'un chiffre
  que la base démentirait devant le jury.
- L'**heure en cours** n'est affichée qu'à titre informatif : une commande créée pendant que Spark
  lisait Kafka est déjà en base sans être encore dans le topic (le relais publie à la seconde). Faire
  échouer le job là-dessus serait une fausse alerte, exactement le genre de test instable qui finit par
  être ignoré.

### Ce que le garde-fou a déjà attrapé

Le 10 décembre 2026, le job s'est arrêté sur une heure révolue : 14 commandes côté flux, 0 côté
PostgreSQL. Ce n'était pas un défaut du flux. Les tests d'intégration d'`orders-service` créaient de
vraies commandes (donc une ligne d'outbox publiée sur Kafka dans la seconde par le relais du
conteneur), puis les **supprimaient** en base pour pouvoir rejouer leurs clés d'idempotence. Un
événement publié ne se rattrape pas : le flux avait raison, la base avait perdu les lignes.

Le ménage des tests ne supprime donc plus que les **clés d'idempotence**
(`services/orders-service/test/integration/setup.ts`) ; les commandes de test restent en base, comme
une commande réelle qui n'est jamais supprimée. Le message d'erreur du job nomme désormais les deux
causes possibles d'un écart (commande supprimée après publication d'un côté, relais d'outbox arrêté
de l'autre) et la façon d'en sortir. C'est la démonstration que le rapprochement sert à quelque
chose : il a trouvé une incohérence que personne ne cherchait.

### Ce que le flux ne fait pas

Le relevé horaire ne couvre que les commandes **publiées depuis la mise en route de Kafka**. Les
120 000 commandes du jeu de démonstration, elles, viennent de la photo batch
(`curated/postgres/orders/` → `gross-sales-daily` → `consumption/overview/summary.json`, servi par
`GET /v1/dashboard/summary`). Les deux chiffres de l'écran n'ont donc pas la même fraîcheur **ni la
même portée**, et c'est assumé : le relevé batch donne le jour entier, le flux donne l'heure qui vient
de s'écouler. C'est le même partage batch/flux que pour le stock (ADR-012).

## Conséquences

**Ce que cela apporte**

- Le parcours complet est démontrable en une commande : commande passée sur la boutique →
  `python market.py stream-orders` → la commande apparaît dans le relevé horaire de l'écran.
- Le rejeu complet du topic (`--rejeu`) ne change aucun chiffre : la déduplication et l'idempotence se
  prouvent au lieu de se raconter.
- Le chiffre affiché est **rapproché de la base** à chaque exécution, automatiquement.
- Les quatre brouillons `overview_*` disparaissent, et avec eux les chemins `.../tests/...` dans les
  zones du lac et deux entrées périmées du catalogue de données.

**Ce que cela coûte**

- Une table d'état de plus dans `staging/` et un recalcul complet du relevé à chaque micro-lot.
- Le job a besoin du mot de passe de lecture `svc_batch` pour le rapprochement (passé par
  l'environnement, jamais en dur) ; sans lui, il publie quand même et le dit.
- Une commande créée plus de 10 minutes avant son arrivée dans le flux ne serait pas comptée par
  l'écran — jamais perdue en base, et le rapprochement la signalerait.

**Plan B**

Si le flux est en panne pendant la soutenance, les chiffres du jour (`GET /v1/dashboard/summary`)
restent servis par le batch : seul le graphique horaire se tait (503 explicite, pas de zéros). La
sortie de `python market.py stream-orders` est par ailleurs conservée dans
[`docs/evidence/stream_orders_overview.txt`](../evidence/stream_orders_overview.txt).
