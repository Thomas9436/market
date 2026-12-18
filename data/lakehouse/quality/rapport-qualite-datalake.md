# Rapport de qualité et de validation du Data Lake

## Périmètre au 4 décembre 2026

Le rapport couvre les contrôles effectivement exécutés sur le Lakehouse Market. Il distingue la
validation de l'ingestion, qui vérifie la copie et la fusion des lignes, du contrôle qualité, qui
détermine si une ligne est recevable. Les contrôles documentés couvrent le lot PostgreSQL
`stock` et `warehouses`, le passage de `customers` en `staging`, le jeu
`inventory-quality-demo` et le flux Kafka de test des entrepôts.

| Zone | État vérifié |
|---|---|
| `raw` | Import JDBC des six tables PostgreSQL en Delta et dépôt des messages Kafka de test. |
| `staging` | Contrôle des messages Kafka avant calcul logistique, quarantaine, rapport et état courant. Pseudonymisation du courriel client vérifiée sur la table Delta `postgres/customers/`. |
| `curated` | Historique logistique des événements Kafka acceptés dans `inventory-fill-rates/`, au format Delta. |
| `consumption` | Dernier état valide par entrepôt dans `inventory-current/`, lu par le Dashboard API. |

## Validation de l'ingestion PostgreSQL

Le [job PySpark JDBC](../../batch/spark/postgres_to_raw.py) lit PostgreSQL avec le rôle `svc_batch`
et écrit des tables Delta sous `s3a://raw/postgres/`. Le chargement initial a produit les
comptages suivants à la relecture dans MinIO.

| Table PostgreSQL | Lignes relues après le chargement initial |
|---|---:|
| `inventory.warehouses` | 6 |
| `inventory.stock` | 1 423 |
| `orders.orders` | 120 001 |
| `orders.order_items` | 180 947 |
| `orders.customers` | 20 000 |
| `payments.payments` | 120 000 |

Le test de `stock` a confirmé la mise à jour de la clé `(product_id=1, warehouse_id=2)` de 3 à 4
unités et l'absence de doublon après relance. `warehouses` est relue entièrement puis fusionnée
par `warehouse_id`. `order_items` est désormais lue en incrémental sur `updated_at` et fusionnée
sur sa clé `(order_id, line_no, order_created_at)`. Le job publie cet horodatage dans la colonne
Delta existante `source_changed_at`. Ce chargement ne répercute pas les suppressions physiques.

### Protocole de test des mises à jour incrémentales

Le test de `orders`, `customers` et `payments` utilise une base PostgreSQL temporaire créée à
partir du schéma de `market` et un préfixe MinIO séparé. Pour chaque table, le premier chargement
contient deux enregistrements synthétiques, l'un daté d'une heure et l'autre de sept jours. Une
mise à jour SQL modifie l'enregistrement récent. Le job est relancé deux fois, avec les mêmes
clés et les mêmes règles de fusion que le job du dépôt. Le deuxième passage contrôle la mise à
jour et le troisième vérifie qu'une relance sans changement ne crée ni ligne supplémentaire ni
mise à jour inutile. Les métriques Delta permettent de vérifier que la ligne ancienne reste hors
de la fenêtre de lecture d'une journée.

| Table | Clé de la ligne testée | Champ modifié | Version 0 | Version 1 | Relance en version 2 |
|---|---|---|---|---|---|
| `orders` | `order_id = 970001` et `created_at` de la ligne | `shipping_city` | `Avant Test` | `Après Test` | `Après Test` |
| `customers` | `customer_id = 970001` | `marketing_opt_in` | `false` | `true` | `true` |
| `payments` | `payment_id = 00000000-0000-4000-8000-000000970001` | `status` avec renseignement de `processed_at` | `PENDING` | `AUTHORIZED` | `AUTHORIZED` |

Pour chacune des trois tables, Spark a relu deux lignes à chaque passage, avec une seule
occurrence de la clé testée. Les métriques de fusion suivantes sont identiques pour les trois
tables.

| Exécution | Lignes source dans la fenêtre | Lignes cibles mises à jour | Lignes cibles insérées | Total relu |
|---|---:|---:|---:|---:|
| Après modification dans PostgreSQL | 1 | 1 | 0 | 2 |
| Relance sans modification | 1 | 0 | 0 | 2 |

Delta a enregistré une version de fusion supplémentaire à la relance, sans modification de
ligne. Les tables et leurs journaux de validation restent consultables sous
`s3a://raw/validation/batch-incremental-20261203161446/`, aux chemins `orders/`, `customers/`
et `payments/`. La base de test temporaire a été supprimée après l'exécution. Les contrôles
couvrent une mise à jour et sa relance par table sur des données synthétiques.

### Validation des entrepôts et des lignes de commande

La [migration PostgreSQL](../../postgres/init/11_order_items_updated_at.sql) ajoute `updated_at`
aux lignes de commande et le met à jour par trigger. Le test a repris une table Delta créée avec
l'ancien schéma, renseigné les horodatages des deux lignes existantes sans insertion, puis
vérifié la mise à jour de `warehouse_id` de 1 à 2. Le trigger a bien fait avancer `updated_at`.
Pour les entrepôts, la capacité a été modifiée de 100 à 120. Les deux tables contenaient deux
lignes avant et après chaque chargement.

| Table | Stratégie | Lignes lues après modification | Lignes mises à jour | Lignes insérées | Relance sans changement |
|---|---|---:|---:|---:|---|
| `warehouses` | Lecture complète, fusion par clé | 2 | 1 | 0 | 2 lues, 0 mise à jour, 0 insertion |
| `order_items` | Fenêtre incrémentale sur `updated_at`, fusion par clé | 1 | 1 | 0 | 1 lue, 0 mise à jour, 0 insertion |

Les preuves Delta de ce test isolé sont conservées sous
`s3a://raw/validation/warehouse-order-items-20261203163531/`.
Après application de la migration dans la base locale `market`, le premier chargement a
renseigné l'horodatage de **180 947** lignes existantes dans `raw/postgres/order_items/`,
avec **0 insertion** selon le journal Delta.

## Validation du stock et des entrepôts en batch

Le [job PySpark](../../batch/spark/stock_lakehouse.py) lit les tables Delta de
`raw/postgres/`, écrit les lignes distinctes dans `staging/postgres/` et vérifie les
clés produit–entrepôt, les quantités de stock et les capacités. Les chiffres ci-dessous
proviennent de la sortie du terminal de la recette locale.

| Table | Lignes dans `raw` | Lignes dans `staging` | Lignes relues dans `curated` |
|---|---:|---:|---:|
| `stock` | 1 423 | 1 423 | 1 423 |
| `warehouses` | 6 | 6 | 6 |

Les trois tables sous `curated/quarantine/postgres/` contenaient **0 ligne** lors de cette
exécution : `stock_invalid`, `warehouses_invalid` et `stock_duplicate_keys`.

Un essai séparé a écrit puis relu dans `s3a://curated/quarantine/tests/stock/` la ligne
de test suivante.

| Produit | Entrepôt | Quantité | Réservé | Motif relu |
|---:|---:|---:|---:|---|
| 1 | 2 | 4 | 8 | `RESERVED_EXCEEDS_QUANTITY` |

Le job écrit désormais les rejets avant d'interrompre la publication si un contrôle
échoue. Pour valider cet ordre avec le code du job, la recette a lu les deux tables de
`staging` et injecté la ligne 4/8 en mémoire. Le test a écrit une ligne de stock invalide
dans la quarantaine Delta dédiée
`s3a://curated/quarantine/tests/stock-batch/market-stock-check-b8xzit3t/stock_invalid/`,
puis a constaté l'arrêt attendu de la publication. La relecture a confirmé le motif
`RESERVED_EXCEEDS_QUANTITY`. Les deux tables métier de `curated` et la table de
`consumption` sont restées lisibles, avec les mêmes versions Delta avant et après le test.

La table Delta `s3a://consumption/postgres/warehouse-fill/` a été relue avec **6 entrepôts**.
Pour `WH-PAR-N`, le calcul donne 109 802 unités sur une capacité de 120 000, soit
**91,5 %** après arrondi. Le seuil de **90 %** est dépassé et le statut relu est
`SATURATION_PROCHE`. Les cinq autres entrepôts ont le statut `NORMAL`.

### Reproduire le lot nominal

Depuis la racine du dépôt, après avoir importé `stock` et `warehouses` dans `raw` :

```bash
docker compose run --rm --build \
  -v "$PWD/data/batch/spark:/work:ro" \
  --entrypoint /opt/spark/bin/spark-submit spark-minio \
  --master 'local[2]' \
  --conf spark.jars.ivy=/tmp/.ivy2 \
  --packages io.delta:delta-spark_2.12:3.2.1 /work/stock_lakehouse.py
```

## Pseudonymisation des clients dans staging

Le [job PySpark](../../batch/spark/customers_raw_to_staging.py) a lu la table Delta
`s3a://raw/postgres/customers/` et a relu sa sortie dans
`s3a://staging/postgres/customers/`. Les résultats ci-dessous proviennent du
terminal de la recette locale.

| Vérification | Résultat observé |
|---|---:|
| Lignes lues dans `raw` | 20 000 |
| Doublons strictement identiques supprimés | 0 |
| Lignes avec identifiant client manquant ou courriel invalide | 0 |
| Identifiants clients en double après dédoublonnage | 0 |
| Lignes relues dans `staging` | 20 000 |

Avant l'écriture, le job normalise le courriel en supprimant les espaces aux
extrémités et en le convertissant en minuscules. Il calcule ensuite `email_code`
avec SHA-256 et un sel fourni par la configuration locale, puis retire la colonne
`email`. La relecture a confirmé l'absence de cette colonne et la présence d'un
code de 64 caractères hexadécimaux sur chaque ligne. Les autres champs personnels,
dont le nom et le téléphone, sont toujours présents dans cette table.

### Validation de la publication des clients dans curated

Le [job PySpark](../../batch/spark/customers_staging_to_curated.py) a contrôlé la
présence et l'unicité de `customer_id`, le format de `email_code` et les valeurs
autorisées de `segment`. Le lot nominal a lu **20 000 lignes** dans `staging` et
publié **20 000 lignes**, relues dans `s3a://curated/postgres/customers/`. La
relecture a confirmé l'absence de la colonne `email`. La table
`s3a://curated/quarantine/postgres/customers_invalid/` contenait **0 ligne**.

Un essai séparé a soumis une ligne synthétique avec `customer_id = 1`,
`segment = STANDARD` et `email_code = bad-code` aux mêmes contrôles que le job.
Après l'arrêt attendu de la publication, la relecture Delta a confirmé **1 rejet**
avec le motif `INVALID_EMAIL_CODE` dans le chemin de test
`s3a://curated/quarantine/tests/customers/market-customer-check-j78z5msp/`.
La table officielle `curated/postgres/customers/` était en version Delta **1**
avant et après l'essai.

## Validation des commandes en batch

Le [job PySpark](../../batch/spark/orders_lakehouse.py) a lu **120 001 commandes**
dans `raw`, puis **120 001 lignes** dans `staging` après dédoublonnage des lignes
identiques. Il a vérifié la clé `(order_id, created_at)`, la présence du client dans
`curated/postgres/customers/`, ainsi que le statut, le canal, le nombre de lignes,
le montant, la devise et la cohérence du motif d'échec.
La quarantaine `curated/quarantine/postgres/orders_invalid/` contenait **0 ligne**.
Les **120 001 commandes** publiées ont été relues dans
`s3a://curated/postgres/orders/`. Ce résultat couvre le lot nominal.

## Validation des lignes de commande et des paiements en batch

Le [job PySpark](../../batch/spark/order_items_payments_lakehouse.py) a exécuté le
parcours `raw → staging → curated` sur les deux tables Delta.

| Table | Lignes dans `raw` | Lignes dans `staging` | Lignes relues en quarantaine | Lignes relues dans `curated` |
|---|---:|---:|---:|---:|
| `order_items` | 180 947 | 180 947 | 0 | 180 947 |
| `payments` | 120 000 | 120 000 | 0 | 120 000 |

Pour les lignes de commande, le job a contrôlé la clé composée, le rattachement
à une commande par identifiant et date de création, la quantité, le prix unitaire
et le montant de la ligne. Pour les paiements, il a vérifié l'identifiant du
paiement et la clé d'idempotence, le rattachement par identifiant de commande,
le montant, la devise, le moyen de paiement, le statut et les conditions de refus
et de remboursement. Les sorties se trouvent dans `curated/postgres/order_items/`
et `curated/postgres/payments/`. Ces résultats couvrent le lot nominal.

Un essai séparé a repris une ligne de chaque table `staging` et l'a modifiée
en mémoire avant d'appliquer les règles du job. Chaque table Delta de test a
été relue avec un seul rejet et le motif attendu.

| Table | Valeur injectée | Motif relu | Version Delta de la table officielle avant et après |
|---|---|---|---:|
| `order_items` | `quantity = 0` | `INVALID_QUANTITY` | 0 |
| `payments` | `amount_cents = 0` | `INVALID_AMOUNT` | 0 |

Les rejets sont sous `s3a://curated/quarantine/tests/order-items-payments-20261204/`,
dans les sous-dossiers `order_items/` et `payments/`.

## Contrôle qualité du jeu logistique

| Champ | Valeur |
|---|---|
| Date de validation | 3 décembre 2026 |
| Jeu de données | `inventory-quality-demo`, six lignes de test |
| Source | `s3a://staging/inventory-quality-demo.csv` |
| Traitement | [Contrôles PySpark et écriture Delta](../../streaming/spark-jobs/inventory_quality_demo.py) |
| Périmètre | Exécution locale sur un jeu de test indépendant du flux logistique automatisé |

### Règles de contrôle

| Contrôle | Motif de rejet |
|---|---|
| L'identifiant de l'événement est renseigné. | `MISSING_EVENT_ID` |
| L'identifiant de l'entrepôt est renseigné. | `MISSING_WAREHOUSE_ID` |
| La capacité est un entier strictement positif. | `INVALID_CAPACITY` |
| Le stock est un entier positif ou nul. | `INVALID_STOCK` |
| L'identifiant de l'événement est unique dans le lot. | `DUPLICATE_EVENT_ID` |

Le script retient le premier motif applicable dans l'ordre du tableau. Pour un identifiant répété,
il place toutes les occurrences en quarantaine.

### Résultats vérifiés dans MinIO

Le rapport JSON produit par Spark contient les compteurs suivants.

```json
{"total":6,"accepted":2,"rejected":4}
```

Les quatre lignes en quarantaine se répartissent ainsi.

| Motif | Nombre de lignes | Identifiant |
|---|---:|---|
| `MISSING_WAREHOUSE_ID` | 1 | `quality-004` |
| `INVALID_CAPACITY` | 1 | `quality-003` |
| `DUPLICATE_EVENT_ID` | 2 | `quality-005` |
| **Total** | **4** | |

`quality-001` et `quality-002` ont été acceptés. `quality-001` décrit un stock de 95 unités pour
une capacité de 100. La ligne est valide et son taux de remplissage dépasse le seuil d'alerte métier.

![Fichier du rapport qualité dans le navigateur d’objets MinIO](images/rapport-console-minio.png)

*Console MinIO, dossier `staging/quality-reports/inventory-quality-demo/` contenant le rapport JSON.*

![Fichiers des lignes rejetées dans le navigateur d’objets MinIO](images/quarantaine-console-minio.png)

*Console MinIO, dossier `staging/quarantine/inventory-quality-demo/` contenant les fichiers JSON des quatre lignes rejetées.*

### Sorties de l'exécution

| Sortie | Format | Chemin MinIO |
|---|---|---|
| Données acceptées | Delta Lake | `s3a://curated/inventory-quality-demo/` |
| Lignes rejetées avec leur motif | JSON | `s3a://staging/quarantine/inventory-quality-demo/` |
| Compteurs du lot | JSON | `s3a://staging/quality-reports/inventory-quality-demo/` |

### Reproduire le test qualité

Créer un fichier `inventory-quality-demo.csv` avec le contenu suivant et le téléverser à la racine
du bucket `staging`.

```csv
event_id,warehouse_id,stock,capacity
quality-001,WH-01,95,100
quality-002,WH-02,30,100
quality-003,WH-03,10,0
quality-004,,20,100
quality-005,WH-01,85,100
quality-005,WH-01,85,100
```

Depuis la racine du dépôt, lancer le job avec Docker Compose. Chaque exécution remplace les trois
sorties de démonstration listées ci-dessus.

```bash
docker compose run --rm --build \
  -v "$PWD/data/streaming/spark-jobs:/work:ro" \
  --entrypoint /opt/spark/bin/spark-submit spark-minio \
  --master 'local[2]' --conf spark.jars.ivy=/tmp/.ivy2 \
  --packages io.delta:delta-spark_2.12:3.2.1 /work/inventory_quality_demo.py
```

## Contrôle qualité dans le flux Kafka logistique

Le [job logistique continu](../../streaming/spark-jobs/inventory_raw_to_staging.py) applique les
contrôles après la lecture du JSON et avant le calcul du taux de remplissage. Un message illisible
ou incompatible avec le schéma est identifié par `INVALID_PAYLOAD`. Les autres règles sur les
champs sont communes au [test de qualité CSV](../../streaming/spark-jobs/inventory_quality_demo.py).
Le flux conserve la première occurrence valide d'un `event_id` dans le topic de test à une
partition. Les occurrences valides suivantes sont classées `DUPLICATE_EVENT_ID`, sans retirer
la première du calcul.

| Sortie du flux | Emplacement MinIO |
|---|---|
| Messages rejetés, avec le message d'origine, la partition, l'offset et le motif | `s3a://staging/quarantine/inventory-events/` |
| Compteurs et ventilation par motif | `s3a://staging/quality-reports/inventory-events/` |
| Historique des événements acceptés et de leur taux de remplissage | `s3a://curated/inventory-fill-rates/` |
| Dernier état valide par entrepôt, lu par le Dashboard API | `s3a://consumption/inventory-current/` |

Le rapport est recalculé sur les messages présents dans `raw/inventory-events/`. Les rejets
restent disponibles en quarantaine. Si le nouvel état valide est identique à l'état déjà publié,
le job conserve les fichiers lus par le Dashboard.

### Validation de bout en bout

Les messages ci-dessous ont été publiés dans `market.inventory.snapshots.test`. Les motifs
ont été relus depuis MinIO et l'état de `WH-01` a été contrôlé via l'API logistique derrière
Traefik sur `/api/v1/dashboard/logistics`.

| Événement de test | Résultat dans le flux | État renvoyé pour `WH-01` |
|---|---|---|
| Stock de 99, capacité de 0, offset 6 | `INVALID_CAPACITY` en quarantaine | 95 %, alerte active, réponse identique à l'état initial |
| Stock de 85, capacité de 100, offset 7 | Événement accepté | 85 %, alerte désactivée |
| Même `event_id`, stock de 99, capacité de 100, offset 8 | `DUPLICATE_EVENT_ID` en quarantaine | 85 %, alerte désactivée, réponse identique à l'état précédent |
| Événement valide de restauration, stock de 95 et capacité de 100 | Événement accepté | 95 %, alerte active, état initial du test restauré |

Le rapport JSON relu après ce scénario du 3 décembre contenait **10 événements**, **8 acceptés** et **2 rejetés**.
`WH-02` est resté à 30 % pendant le test.

### Validation de la publication dans les zones finales

Le premier chargement de `curated/inventory-fill-rates/` a enregistré les **8 événements
acceptés** déjà présents dans `raw`. Le job a relu cette table Delta et publié deux lignes dans
`consumption/inventory-current/`. La réponse du Dashboard API à partir de cette nouvelle zone
était identique à la réponse précédente de `staging` avant son basculement.

Après le basculement, un événement de capacité nulle a été mis en quarantaine. Le checkpoint
a avancé, et la version Delta de `curated`, les fichiers de `consumption` ainsi que la réponse
du Dashboard sont restés identiques. Un événement valide a ensuite créé une nouvelle version
Delta et fait passer `WH-01` à 85 % sans alerte. Un dernier événement a restauré son état de
départ à 95 % avec alerte. `WH-02` est resté à 30 %.

Le 4 décembre, après redémarrage avec les mêmes checkpoints, le nouvel événement
`zones-verify-20261204093055` a été relu dans `consumption` par le Dashboard API, avec deux
entrepôts et les mêmes taux de 95 % et 30 %.

### Recette finale de la logistique le 4 décembre

Le navigateur est resté ouvert sur `/logistics.html` derrière Traefik, sans rechargement manuel.
Après avoir placé `WH-01` à 85 %, trois événements ont été publiés dans le topic Kafka de test.

| Événement pour `WH-01` | Résultat observé |
|---|---|
| Stock de 95 et capacité de 100 | La page est passée à **95 % · Alerte**. |
| Stock de 99 et capacité de 0 | L'événement d'offset 16 a été relu dans la quarantaine avec le motif `INVALID_CAPACITY`. La réponse du Dashboard API et l'affichage sont restés à **95 % · Alerte**. |
| Stock de 85 et capacité de 100 | La page est revenue à **85 % · Normal**. |

`WH-02` est resté à 30 % sans alerte. Les deux captures ci-dessous proviennent de la page
réelle interrogée pendant le test.

![Page logistique avec WH-01 en alerte à 95 %](images/logistique-alerte-95.png)

![Page logistique avec WH-01 revenu à l’état normal à 85 %](images/logistique-normal-85.png)

### Reprise du job Spark depuis le checkpoint

Le job `market-logistics-ingestion`, qui transfère Kafka vers `raw`, a été arrêté. Pendant
l'arrêt, l'événement `acceptance-20261204093544-recovered` a été publié et relu directement
dans Kafka, sur la partition 0 à l'offset 18. Il portait le stock de `WH-01` à 88 unités
sur une capacité de 100. Le job a ensuite redémarré avec le même checkpoint
`s3a://staging/_checkpoints/inventory-kafka-to-raw/`.

| Moment | Dernier lot validé dans le checkpoint | Messages relus dans `raw` | État affiché de `WH-01` |
|---|---:|---:|---|
| Avant l'arrêt | 17 | 18 | 85 % · Normal |
| Pendant l'arrêt, après publication | 17 | 18 | 85 % · Normal |
| Après redémarrage | 18 | 19 | 88 % · Normal |

La comparaison des couples `(partition, offset)` avant et après le redémarrage a retrouvé
tous les anciens messages et une seule occurrence du nouvel événement. Un dernier événement
valide a rétabli `WH-01` à 95 %, son état avant la recette.

## Indicateurs de ventes brutes dans consumption

Le [job PySpark](../../batch/spark/gross_sales_consumption.py) utilise
`AUTHORIZED` comme paiement éligible pour cette première version. Il inclut
aussi `REFUNDED` lorsque le paiement initial a un `processed_at`, en conservant
le jour du paiement initial. La date de vente est calculée en `Europe/Paris`.
Les montants des ventes suivent les lignes de commande et restent en centimes
d'euro. Une ligne sans entrepôt garde son montant et sa quantité.

| Table sous `consumption/postgres/` | Contenu |
|---|---|
| `gross-sales-lines` | Lignes de vente permettant de compter les commandes distinctes après filtrage. |
| `gross-sales-daily` | Transactions, ventes et quantités brutes par jour de paiement. |
| `gross-sales-by-product-warehouse` | Les mêmes mesures par jour, produit et entrepôt. Additionner les transactions de plusieurs groupes peut compter une commande plusieurs fois. |
| `gross-sales-reconciliation` | Écarts entre montant du paiement et total des lignes, et autres anomalies empêchant une attribution fiable. |

Un écart de montant est signalé, et la vente conserve le montant des lignes.
Les commandes avec plusieurs paiements éligibles, sans date de traitement,
sans commande identifiable ou sans lignes sont exclues des agrégats et signalées
dans la table de rapprochement.

Lors de la recette locale, Spark a relu **160 301 lignes de vente**, **181 lignes
journalières**, **85 925 lignes par jour, produit et entrepôt**, et **0 anomalie
de rapprochement**. Les deux agrégats donnent les mêmes totaux de **692 124 231
centimes** et **174 797 unités**. La somme des transactions journalières donne
**111 556 commandes**, soit le nombre de commandes éligibles.

Depuis la racine du dépôt, après avoir publié les trois tables d'entrée en `curated` :

```bash
docker compose run --rm --build \
  -v "$PWD/data/batch/spark:/work:ro" \
  --entrypoint /opt/spark/bin/spark-submit spark-minio \
  --master 'local[2]' \
  --conf spark.jars.ivy=/tmp/.ivy2 \
  --packages io.delta:delta-spark_2.12:3.2.1 /work/gross_sales_consumption.py
```

### Rapprochement indépendant avec PostgreSQL

Le 5 décembre 2026, `python3 market.py lake-run` a exécuté les huit jobs batch
sur l'environnement local déjà alimenté. Une [requête SQL](../../batch/spark/gross_sales_postgres.sql)
exécutée par PostgreSQL avec le rôle `svc_batch` a recalculé les ventes
directement depuis les trois tables métier. Le
[job de vérification](../../batch/spark/verify_gross_sales.py) a comparé les
lignes dans les deux sens avec `consumption/postgres/gross-sales-daily/`,
par date de paiement à Paris.

| Vérification | Résultat |
|---|---:|
| Journées identiques pour les trois indicateurs | 181 |
| Journées avec un écart, une absence ou un doublon | 0 |
| Commandes distinctes | 111 556 |
| Ventes brutes en centimes | 692 124 231 |
| Unités vendues | 174 797 |

Le [guide du Lakehouse](../README.md#exécuter-le-batch-en-une-commande) décrit
les prérequis, l'ordre des traitements et le message de réussite attendu.

## Historique Delta et contrôles restants

Le [test de time travel](../../streaming/spark-jobs/inventory_delta_demo.py) a relu deux versions
de la même table Delta. La version 0 donne `WH-01` à 95 % avec alerte et la version courante, 1,
donne `WH-01` à 85 % sans alerte.

Les lots nominaux des six tables PostgreSQL sont validés de `raw` à `curated`.
Le rejet d'un `email_code` invalide a été vérifié dans un essai séparé.
L'écriture et la relecture des rejets de `order_items` et `payments` ont été
vérifiées dans un essai séparé. Les indicateurs nets restent à calculer à partir
de données de remboursement et de retour détaillées.
