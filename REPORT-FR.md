# Market - Plateforme de données pour le commerce en ligne
Lien du dépôt : https://anonymous.4open.science/r/market-data-platform

Ce rapport technique couvre les quatre volets du cursus SQL / NoSQL, Data Lake / Lakehouse, microservices et API, et traitement en temps réel. Les chapitres présentent la réalisation et les tests de recette. Les annexes techniques sont référencées en fin de rapport.

[[_TOC_]]

## 1. Contexte et architecture générale

### 1.1 Contexte et objectifs métier

#### Contexte métier

Market est une enseigne fictive de vente en ligne du cas pédagogique. Elle gère le catalogue, les commandes, les paiements, la logistique et la relation client. Chaque jour, la plateforme traite des millions de clics, de recherches, de commandes et de retours. Initialement, chaque métier gère sa propre base relationnelle. Les rapports produits par lots à J+1 retardent le suivi des ventes et la détection des risques de stock. Aucun écran ne centralise les échecs de paiement successifs en temps réel. Pendant les promotions et le Black Friday, les transactions et les consultations doivent rester disponibles malgré les pics de trafic.

Market confie à notre équipe d’ingénierie des données la conception de la plateforme et la livraison d’un prototype fonctionnel. Les équipes produit doivent consulter le catalogue et les stocks disponibles, le commerce en ligne doit suivre les commandes et les paiements, et la logistique doit connaître le remplissage des entrepôts. La BI et le marketing ont besoin d’indicateurs réutilisables sur les ventes et les parcours d’achat. Chaque domaine conserve ses transactions et expose ses fonctions par des API documentées. Le Lakehouse centralise les données d’analyse communes. Nous vérifions la faisabilité en environnement local selon les objectifs suivants, avant la soutenance.

#### Objectifs SMART de recette

| Objectif métier | Critères et délais de validation |
|----|----|
| **Croiser les données des métiers** pour fournir une source commune aux ventes et à la logistique | Importer depuis PostgreSQL les commandes, lignes, clients, stocks, entrepôts et paiements, soit **6 tables** à traiter de raw à curated. Comparer les ventes quotidiennes à une requête SQL indépendante selon la journée de Paris. Pour les trois indicateurs bruts du lot de démonstration, le nombre de jours en écart doit être de **0**. Dès staging, remplacer chaque adresse électronique par un code. |
| **Permettre l’achat et la consultation interne** | Créer puis consulter une commande par REST, interroger un produit par GraphQL et afficher les commandes ou les entrepôts sur le tableau de bord interne. Un achat normal doit produire **1 commande payée**. Une API protégée doit renvoyer, pour un jeton invalide, le code **401** et, pour un rôle insuffisant, le code **403**. |
| **Signaler rapidement les événements critiques** | Valider **1 scénario** en temps réel. Pour un même client, la règle de démonstration détecte **au moins 3 refus en 15 minutes**. Si Spark fonctionne déjà, le délai entre le franchissement du seuil et l’affichage de l’alerte doit rester **inférieur ou égal à 5 minutes**. |
| **Reprendre le traitement après une panne** | Arrêter volontairement le traitement Spark des commandes et passer une commande test. Après redémarrage, prévoir **5 minutes au maximum** pour rattraper le retard depuis le checkpoint initial. Vérifier que la commande est comptée **une seule fois** et que le total horaire concorde avec PostgreSQL. |
| **Reproduire une pointe de charge** | Simuler localement avec Locust **20 utilisateurs** envoyant des requêtes mixtes via la passerelle pendant **60 secondes**. Sur l’ensemble des requêtes de cet essai, le prototype doit atteindre **0 échec et un p95 de 500 ms au plus**. Conserver aussi les résultats par interface. |

Le seuil de déclenchement, le délai d’affichage de l’alerte, la latence des API et le temps de rattrapage mesurent des phénomènes distincts. La cible de cinq minutes et les critères de charge concernent le prototype local. Les millions d’événements quotidiens du scénario orientent le dimensionnement futur. La capacité en pointe reste à tester dans un environnement proche de la production.

### 1.2 Architecture générale

**Figure 1 — Architecture générale de Market**

![Architecture de Market](docs/architecture/report-images/market-architecture.svg)

**Sources et stockage opérationnel.** La boutique crée des commandes, des paiements et des mouvements de stock, enregistrés dans les schémas PostgreSQL `orders`, `payments` et `inventory`. Catalogue stocke les descriptions et les attributs des catégories dans MongoDB. Un simulateur génère les consultations et les ajouts au panier. Les bases métier servent les transactions courantes. Les traitements analytiques utilisent ensuite les données ingérées.

**Entrepôts, clients et attributs.** PostgreSQL conserve les entrepôts et leurs capacités dans `inventory.warehouses`, les quantités en stock et réservées par produit et par site dans `inventory.stock`, et les clients dans `orders.customers`. Le schéma `auth` gère les comptes, rôles et jetons. Les champs `category` et `subcategory` classent les produits. Les champs de `attributes` varient selon la sous-catégorie. Un casque possède `battery_hours` et `noise_cancelling`, des chaussures ont `sizes_available` et `material`, un chargeur rapide a `power_w` et `ports`.

#### Ingestion et traitements analytiques

**Ingestion.** Deux circuits répondent à des rythmes de mise à jour différents.

| Mode | Fonctionnement dans Market | Intérêt et contraintes |
|----|----|----|
| Par lots | Avec un rôle en lecture seule, PySpark lit six tables PostgreSQL via JDBC et les écrit dans MinIO, en zone `raw`. Les entrepôts sont relus intégralement puis fusionnés par clé. Les autres tables sont lues selon la date de modification. | Import de l’historique, référence analytique et rapprochement. La fraîcheur dépend des exécutions. Il faut gérer les bornes incrémentales et les relances. |
| En continu | Commandes et Stock écrivent dans leurs outbox transactionnelles. Les relais publient les événements dans Kafka, tout comme le simulateur de clics. Spark Structured Streaming reprend la lecture de Kafka à partir des checkpoints et alimente le lac. | Kafka conserve les événements. Services et Spark avancent à leur rythme. L’affichage est rapide, mais il faut gérer les nouvelles tentatives, les doublons et la supervision. |

**JDBC et planification.** JDBC est l’interface standard de connexion de Java aux bases relationnelles. PySpark appelle le lecteur JDBC de Spark. Le pilote PostgreSQL exécute les requêtes avec le rôle en lecture seule `svc_batch`. Le chapitre 3 décrit les six tables et leurs clés incrémentales. La commande `python3 market.py lake-run` lance le traitement à la demande. Le dépôt ne prévoit aucune exécution nocturne automatique.

**Délais du flux.** En mode continu, l’ingestion et les principales transformations tentent de démarrer un micro-lot toutes les **5 secondes**. Si le précédent est encore actif, le démarrage attend. Le délai jusqu’à l’écran inclut la publication depuis l’outbox, l’attente dans Kafka, le calcul Spark, l’écriture des objets et l’interrogation périodique du navigateur. Il faut mesurer ce délai indépendamment de la fréquence de déclenchement.

**Stockage et calcul analytiques.** MinIO stocke les objets. Delta Lake gère les validations et les versions des tables par son journal transactionnel. Spark nettoie, contrôle et agrège les données. Les lots passent de `raw` à `consumption` via `staging` et `curated`. Certains flux produisent directement des instantanés à partir des événements ingérés. Ainsi, dans la table clients, `staging` remplace le courriel par `email_code` avant tout passage en `curated` après validation.

#### Services et accès aux indicateurs

**Exposition et services.** Chaque service fournit une fonction métier aux autres modules. Commandes crée et consulte les commandes, Stock réserve et libère les articles, Paiement traite les règlements et Catalogue expose les produits par GraphQL. La boutique et le tableau de bord partagent une application Next.js. Le serveur de la boutique appelle les API via Traefik. Sur les routes protégées, Traefik fait vérifier le JWT par Auth puis transmet la requête au service qui contrôle les droits. Commandes, Stock et Paiement ont chacun leur schéma et leur rôle PostgreSQL. Le catalogue réside dans MongoDB. L’API Dashboard alimente les écrans. Le navigateur passe par Traefik avec le préfixe externe `/api`. Le tableau détaille les principales routes, leurs sources et les accès.

| Interface | Réponse et source |
|----|----|
| `/api/v1/dashboard/summary` | Indicateurs de synthèse publiés dans MinIO. |
| `/api/v1/dashboard/overview/orders` | Commandes par heure issues du JSON publié par le flux des commandes. |
| `/api/v1/dashboard/logistics`, `/api/v1/dashboard/alerts` | Remplissage et alertes issus du flux de stock dans MinIO. |
| `/api/v1/dashboard/shop-activity`, `/api/v1/dashboard/stream` | Activité d’achat et état des flux issus des instantanés MinIO. |
| `/api/v1/dashboard/services` | Disponibilité, trafic, taux de 5xx et latence p95 interrogés en direct dans Prometheus. Accès administrateur. |

Toutes ces routes exigent un jeton utilisateur valide. Traefik renvoie `401` si le jeton manque ou est invalide. L’API Dashboard vérifie les rôles autorisés par route et renvoie `403` si les droits sont insuffisants.

**Gouvernance, exploration et observabilité.** Le catalogue indique la source, le responsable métier et le mode de mise à jour de chaque jeu de données pour en faciliter la recherche et la compréhension. Les contrats des API et événements Kafka définissent les échanges entre producteurs et consommateurs. Spark contrôle la qualité et isole les anomalies. Docker Compose et `market.py` lancent services et traitements. GitLab CI automatise les contrôles. Prometheus collecte le trafic, les erreurs et la latence. Grafana affiche l’état des services. OpenTelemetry transmet les traces à Tempo via le Collector pour localiser les services qui ralentissent une requête.

#### Routes protégées et droits par rôle

| Route | Authentification et autorisation |
|----|----|
| `/v1/orders*`, `/v1/inventory*`, `/v1/warehouses*`, `/v1/payments*`, `/v1/me`, `/v1/admin/*` | Traefik fait vérifier le JWT par Auth. Le service cible contrôle l’action et le rôle. |
| `/api/v1/dashboard/*` | Sept routes externes protégées. Les quatre rôles humains accèdent à la synthèse, aux commandes horaires, aux alertes de stock et à l’activité d’achat. Logistique et métriques des flux sont réservées à `admin`, `analyst`, `logistics`. La santé des services est réservée à `admin`. |
| `/graphql` | Traefik relaie et limite le débit. Catalogue vérifie le rôle par champ GraphQL. `health` est public. La lecture des produits exige un rôle autorisé. Création, modification et archivage sont ouverts à `admin` et `catalog_manager`. La suppression définitive exige le rôle `admin` et une validation métier. |
| `/v1/auth/login`, `/v1/auth/token`, `/v1/auth/refresh`, `/v1/auth/logout`, `/.well-known/jwks.json` | La passerelle accepte ces routes. Selon l’action, Auth vérifie le mot de passe, les identifiants techniques ou le jeton de renouvellement. JWKS expose les clés publiques de vérification. |

| Rôle | Principaux droits |
|----|----|
| `admin` | Accès complet au tableau de bord et à la santé des services, gestion du catalogue et opérations sur commandes, stocks et paiements selon les contrats. |
| `catalog_manager` | Synthèse, alertes, activité d’achat, lecture et gestion du catalogue. Aucun accès à la santé des services ni à l’instantané logistique. |
| `analyst` | Consultation des commandes, entrepôts, produits, ventes et métriques des flux. Les écritures du catalogue et la santé des services ont leurs propres restrictions. |
| `logistics` | Commandes, entrepôts, logistique et certaines métriques des flux. Mise à jour du stock et confirmation de la consommation selon le contrat Stock. |
| `service_account` | Rôles techniques limités par les portées et les contrats. `svc-shop` lit les produits et passe commande. `svc-orders` vérifie les prix, réserve et libère les stocks et demande le paiement. |

À la validation du panier, Next.js identifie le client connecté et utilise un compte technique pour soumettre sa commande. Les deux comptes ont des fonctions distinctes. Une identité absente ou invalide entraîne un code `401`, des droits insuffisants un code `403`.

#### Tableau de bord métier de Market

**Figure 2 — Pages du tableau de bord et accès aux données**

![Les cinq onglets et leurs sources](docs/architecture/report-images/market-dashboard.svg)

L’application Next.js héberge le tableau de bord sous `/dashboard`. La boutique s’adresse aux clients. Les équipes internes suivent commandes, catalogue, entrepôts et exploitation dans le tableau de bord. Après connexion, le rôle détermine les onglets visibles. Chaque API contrôle aussi les droits.

| Onglet | Fonctions principales | Source des données |
|----|----|----|
| Vue d’ensemble | Ventes et commandes du jour, tendance horaire, alertes de stock et activité d’achat. | L’API Dashboard lit les résultats de Spark dans MinIO. |
| Commandes | Historique et statut des commandes. | Orders REST API. |
| Catalogue | Consultation et mise à jour des fiches produit. | API GraphQL de Catalogue et données MongoDB. |
| Logistique | Taux de remplissage et saturation par entrepôt. | L’API Dashboard lit l’état courant publié par le flux de stock. |
| Observabilité | Santé des services et métriques des flux. | L’API Dashboard combine les mesures Prometheus et les instantanés MinIO sur les flux. Accès par rôle. |

Grafana offre à l’équipe un écran technique distinct pour examiner les métriques Prometheus, les alertes et les traces Tempo. La figure 1 situe le tableau de bord dans Next.js, son API derrière Traefik et Grafana dans la chaîne de supervision.

### 1.3 Parcours d’une commande de la boutique au tableau de bord

**Figure 3 — Commande, réservation, paiement et compensation en cas d’échec**

![Parcours de commande](docs/architecture/report-images/market-order-flow.svg)

La transaction métier précède la réception des événements par la chaîne analytique. Le numéro de commande relie les deux parcours.

1.  **Passage de la commande.** Le client connecté choisit les articles et valide. Le navigateur transmet automatiquement le cookie de session à Next.js. Le serveur identifie le client puis appelle `POST /v1/orders` via Traefik avec le jeton technique de la boutique. Traefik vérifie ce jeton et transmet la requête à Commandes.
2.  **Coordination de la transaction.** Commandes demande les prix à Catalogue, écrit la commande en attente et ses lignes dans PostgreSQL, réserve les articles auprès de Stock et sollicite Paiement. Si le paiement réussit, la commande passe à `PAID`. En cas de refus, Commandes demande la libération du stock et consigne l’échec.
3.  **Publication des événements.** Le relais de l’outbox publie `order_created` à la création et `order_paid` après paiement dans `market.orders.events`. Si Kafka est indisponible, la base conserve les événements en attente du prochain essai.
4.  **Actualisation des analyses.** Spark ingère les événements dans MinIO, calcule les tendances depuis le lac et actualise la synthèse en temps réel avec les ventes issues des lots. L’API Dashboard lit les résultats publiés et les sert à la page. L’achat laisse ainsi une trace consultable et actualise les indicateurs métier.

### 1.4 Décisions d’architecture (ADR)

Les fiches originales du dépôt reprennent les options, étapes, preuves et travaux envisagés à la date de chaque décision. Les autres chapitres décrivent l’état actuel. Ainsi, ADR-001 envisageait Spring et un partitionnement quotidien des journaux. La réalisation utilise PySpark et des partitions mensuelles.

| Décision | Mise en œuvre et compromis |
|----|----|
| ADR-004 / Stockage | MinIO conserve les objets et Delta Lake gère les versions. Les quatre zones séparent ingestion, préparation, validation et publication. Une lecture historique exige de conserver les fichiers associés. |
| ADR-005 / Accès | Traefik délègue la vérification des jetons à Auth par ForwardAuth. Les services contrôlent les rôles. Une indisponibilité d’Auth affecte les routes protégées. |
| ADR-016 / Ventes du jour | La synthèse associe les ventes du dernier lot aux événements order_paid. La déduplication par order_id empêche de compter deux fois une vente déjà intégrée au lot. |
| ADR-006 / Événements | Kafka fonctionne en mode KRaft. Une outbox transactionnelle conserve les événements en attente si Kafka est indisponible. Le relais peut republier un événement, ce qui impose la déduplication. |
| ADR-007 / Observabilité | Prometheus collecte les métriques et OpenTelemetry transmet les traces à Tempo. Grafana réunit les vues. Ces services consomment des ressources locales et nécessitent une politique de rétention. |
| ADR-015 / Identité | La session identifie le client sans saisie d’un numéro. Le serveur passe commande avec son compte technique. Les contraintes d’unicité encadrent les créations concurrentes de fiches clients. |

#### Retrouver les décisions

Le dossier `docs/adr/` contient les fiches datées, les options comparées, les justifications et les limites retenues par l’équipe.

## 2. SQL / NoSQL

### 2.1 Modèle de données métier

Market répartit les données entre deux systèmes. PostgreSQL conserve les états métier soumis à des contraintes et à des transactions. MongoDB stocke les attributs propres à chaque catégorie de produit. Les services vérifient la correspondance entre les deux bases au moyen du même entier `product_id`.

| Domaine | Stockage | Contenu |
|----|----|----|
| Commandes | PostgreSQL · `orders` | Clients, en-têtes, lignes, historique des statuts, idempotence et événements à publier. |
| Stock | PostgreSQL · `inventory` | Entrepôts, quantités par produit et par site, réservations et mouvements. |
| Paiements | PostgreSQL · `payments` | Montant, devise, état, dates de traitement et de remboursement. |
| Identité et exploitation | PostgreSQL · `auth`, `ops` | Comptes, rôles, jetons et journaux des services. |
| Catalogue | MongoDB · `catalog.products` | Identifiant, nom, prix, catégorie et attributs spécifiques. |

Le couple produit-entrepôt identifie le stock. Un produit peut être présent sur plusieurs sites. Les quantités physiques et réservées sont positives ou nulles. La réservation ne peut excéder le stock. Toute ligne appartient à une commande existante. Le numéro de commande relie paiements et commandes. Les services vérifient cette relation via les API et par rapprochement des données.

**Figure 4 — Modèle physique de données (MPD) · principales colonnes**

![Modèle PostgreSQL et MongoDB](docs/architecture/report-images/market-mpd.svg)

#### Contraintes du modèle

| Objet | Modèle et contraintes principales |
|----|----|
| Commandes et lignes | Partitionnement des en-têtes par date de création. Clé primaire `(order_id, created_at)`. Les lignes utilisent `(order_id, order_created_at)` pour référencer la commande. Quantité positive. |
| Stock et entrepôts | `inventory.stock` a pour clé primaire `(product_id, warehouse_id)`. La base vérifie la clé étrangère de l’entrepôt. Réservations et mouvements référencent la même clé de stock. |
| Paiements | `payment_id` identifie le paiement. `order_id` relie les services. Montant en centimes. |
| Comptes et journaux | Utilisateurs et rôles sont reliés par `auth.user_roles` dans une relation plusieurs-à-plusieurs. Les jetons de renouvellement appartiennent aux utilisateurs. Journaux dans `ops.app_logs`. |
| Documents produit | `catalog.products` impose l’unicité de l’entier `product_id`. JSON Schema valide le catalogue. L’application vérifie la correspondance avec PostgreSQL. |

**Bénéfices et contraintes.** PostgreSQL garantit les contraintes transactionnelles et les écritures atomiques. Il faut maintenir migrations, index, partitions et procédures de restauration. MongoDB permet de faire évoluer les attributs par catégorie au fil des documents. L’équipe doit maintenir une seconde base et vérifier les liens entre produits dans les services. L’annexe A reprend les scripts de création.

#### Schéma physique des données

Le diagramme montre les relations. Le schéma physique précise colonnes, types, clés et partitionnement des objets créés par les scripts.

| Table | Colonnes principales et types | Contraintes et relations |
|----|----|----|
| `orders.customers` | `customer_id BIGINT`, `customer_ref VARCHAR`, `email CITEXT`, `updated_at TIMESTAMPTZ` | Numéro client et courriel uniques. |
| `orders.orders` | `order_id BIGINT`, `created_at TIMESTAMPTZ`, `customer_id BIGINT`, `status orders.order_status`, `total_cents INTEGER` | Clé primaire double, clé étrangère client, partitions mensuelles par plage. |
| `orders.order_items` | `order_id BIGINT`, `order_created_at TIMESTAMPTZ`, `line_no SMALLINT`, `product_id INTEGER`, `warehouse_id SMALLINT`, `quantity INTEGER`, `unit_price_cents INTEGER` | Clé primaire triple et référence double à la commande. Montant calculé par multiplication du prix unitaire par la quantité. |
| `inventory.warehouses` | `warehouse_id SMALLINT`, `code VARCHAR`, `name VARCHAR`, `capacity_units INTEGER` | Clé primaire sur l’identifiant, code unique, capacité positive. |
| `inventory.stock` | `product_id INTEGER`, `warehouse_id SMALLINT`, `quantity INTEGER`, `reserved INTEGER`, `available INTEGER` | Clé composée produit-entrepôt, référence à l’entrepôt. Disponible calculé à partir du stock et des réservations. |
| `inventory.reservations / stock_movements` | `reservation_id UUID` ou `movement_id BIGINT`, `product_id INTEGER`, `warehouse_id SMALLINT` | Référence au stock par produit et entrepôt. |
| `payments.payments` | `payment_id UUID`, `order_id BIGINT`, `amount_cents INTEGER`, `status`, `processed_at TIMESTAMPTZ`, `refunded_at TIMESTAMPTZ` | Clé primaire sur le paiement, clé d’idempotence unique, lien métier par numéro de commande. |
| `auth.users / roles / user_roles / refresh_tokens / service_accounts` | Utilisateur UUID, rôle SMALLINT, compte technique VARCHAR, empreinte du jeton de renouvellement CHAR | Table de liaison utilisateurs-rôles et rattachement des jetons aux utilisateurs. |
| `ops.app_logs / purge_history` | Horodatage `ts TIMESTAMPTZ`, numéro du journal, service, code de statut et identifiant de trace. Identifiant distinct pour le nettoyage | Partitions mensuelles par plage. Historique de nettoyage séparé. |
| `catalog.products` | BSON `product_id int`, `category string`, `subcategory string`, `attributes object`, `price_cents int` | MongoDB vérifie les champs obligatoires, types et valeurs. Numéro produit, SKU et slug uniques. |
| `catalog.counters` | `_id` et valeur du compteur `value` | La clé du document est `product_id`. Attribution atomique des prochains numéros de produit. |

#### Scripts de création

| Composant | Scripts et périmètre |
|----|----|
| Conteneur PostgreSQL | `00_roles_and_databases.sh`, `01_extensions.sql` créent rôles et extensions. `10_schema_orders.sql`, `11_order_items_updated_at.sql`, `20_schema_inventory.sql`, `30_schema_payments.sql`, `40_schema_auth.sql`, `50_schema_ops.sql` définissent tables, index, clés étrangères, partitions et déclencheurs. `90_grants.sql` attribue les droits. `99_bootstrap.sql` assure l’initialisation. |
| Conteneur MongoDB | `01_catalog.js` installe le validateur, les index et le compteur de produits. `02_app_user.js` crée ou met à jour le compte du service Catalogue. |

Les noms des fichiers déterminent leur ordre d’exécution sur un nouveau volume. Sur les volumes existants, les migrations préservent les données métier.

### 2.2 Rôles de base de données et transactions

Chaque service utilise son propre rôle. Commandes gère ses commandes et Stock ses stocks. Le rôle en lecture seule `svc_batch` accède uniquement aux tables nécessaires à l’analyse. En recette, `svc_orders` peut lire les commandes mais se voit refuser la lecture directe des stocks et des paiements. Les droits en base complètent les contrôles des API.

L’en-tête, les lignes et l’outbox sont écrits dans une seule transaction PostgreSQL. Pour vérifier cette limite avec les contraintes réelles, nous avons inséré un en-tête et une première ligne, puis une seconde ligne de quantité nulle. La violation `23514` a entraîné un retour arrière. Ni l’en-tête ni la première ligne ne subsistaient. La libération du stock après refus de paiement relève de la Saga interservices testée au chapitre 4.

### 2.3 Validation des partitions, des index et de la restauration

Commandes et lignes sont partitionnées par plage de dates de création. Une requête limitée à un mois peut exclure les autres mois. Le test PostgreSQL sur la journée ne lit qu’une partition sur 18. Un autre `EXPLAIN ANALYZE` montre l’utilisation d’un index pour les recherches récentes sur un produit et l’exclusion des partitions inutiles. Les plans illustrent le changement de stratégie. Les durées dépendent des données, du cache et de la charge.

Nous avons restauré PostgreSQL dans une base de test distincte et comparé les effectifs et agrégats métier à la source. Pour MongoDB, le test porte sur la collection des produits restaurée dans une base séparée et vérifie **300 documents, 9 index et la configuration de la collection**. Les **28 contrôles** des rôles, contraintes, partitions et cohérences ont réussi. Les preuves figurent dans `verify_postgres.txt`, `explain_demo.txt`, `restore_test.txt`, `restore_test_mongo.txt` et `order_rollback.txt`.

#### Comparaison avec et sans index

``` sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id, status, total_cents, created_at
FROM orders.orders
WHERE customer_id = 3
ORDER BY created_at DESC
LIMIT 20;
```

Lors d’un même test de consultation de l’historique client, la suppression de `idx_orders_customer_created` entraîne un balayage séquentiel de plusieurs partitions suivi d’un tri en **10,913 ms**. Après rétablissement de l’index, le plan utilise un Bitmap Index Scan sur plusieurs partitions en **0,358 ms**. La machine et le cache influent sur ces temps. L’annexe C conserve les plans complets et les résultats des restaurations.

### 2.4 Décisions d’architecture relatives au stockage

**ADR-001.** PostgreSQL assure les transactions et les contraintes des commandes, du stock et des paiements. **ADR-003.** MongoDB héberge les attributs variables du catalogue GraphQL. Les services vérifient les identifiants communs aux deux bases.

#### Partitionnement et index par table

Les clés primaires et contraintes d’unicité créent des index uniques. Les index supplémentaires servent les requêtes métier. Les partitions mensuelles répartissent les lignes entre tables filles et permettent d’exclure des mois selon les dates demandées. BRIN résume des plages de blocs, ce qui convient aux ajouts chronologiques. Un index partiel ne contient que les lignes satisfaisant son prédicat.

| Table | Partitionnement | Index et justification |
|----|----|----|
| `orders.customers` | Table simple | Clé primaire client, référence et courriel uniques. `region` permet la recherche par région. |
| `orders.orders` | Sur `created_at` par mois (RANGE), avec partition par défaut | `(customer_id, created_at DESC)` retrouve les commandes récentes du client,`(status, created_at DESC)` les commandes triées par statut,`created_at DESC` les commandes récentes et `order_ref` une commande précise. |
| `orders.order_items` | Sur `order_created_at` par mois (RANGE), avec partition par défaut | Clé composée par ligne. `(product_id, order_created_at DESC)` retrouve les lignes par produit et `updated_at` filtre les changements à ingérer. |
| `orders.status_transitions` | Table simple | `(from_status, to_status)` La clé primaire contrôle les transitions d’état. |
| `orders.order_status_history` | Table simple | `(order_id, changed_at)` retrouve la chronologie de la commande. `changed_at` BRIN couvre les plages de dates. |
| `orders.idempotency_keys` | Table simple | La clé primaire d’idempotence détecte les doublons. `created_at` BRIN facilite la purge par période. |
| `orders.outbox` | Table simple | `event_id` est la clé primaire. L’index partiel sur `seq` couvre les événements non publiés que le relais lit dans l’ordre. |
| `inventory.warehouses` | Table simple | Clé primaire sur l’identifiant et index unique sur le code de l’entrepôt. |
| `inventory.stock` | Table simple | `(product_id, warehouse_id)` est la clé primaire. Index par entrepôt pour les agrégats. Index partiel de stock faible limité à `available <= safety_stock`. |
| `inventory.reservations` | Table simple | Clé primaire de réservation. Unicité du triplet commande-produit-entrepôt contre les doublons. Pour le statut `RESERVED`, la colonne `expires_at` identifie les réservations expirées. L’index produit-entrepôt localise le stock. |
| `inventory.stock_movements` | Table simple | `occurred_at` BRIN couvre les périodes. `(product_id, warehouse_id, occurred_at)` retrouve les mouvements par produit et entrepôt. |
| `inventory.outbox` | Table simple | `event_id` est la clé primaire. `seq` sert d’index partiel pour les événements de stock non publiés. |
| `payments.payments` | Table simple | Clé primaire de paiement, clé de requête unique. `order_id` retrouve les paiements par commande,`(status, created_at DESC)` les paiements récents de même statut. `created_at` BRIN couvre les périodes. |
| `auth.roles / users` | Table simple | Clés primaires sur les identifiants de rôle et d’utilisateur. Nom de rôle et courriel uniques. |
| `auth.user_roles` | Table simple | `(user_id, role_id)` forme la clé composée. `role_id` permet la recherche inverse par rôle. |
| `auth.service_accounts` | Table simple | `client_id` Clé primaire pour le compte technique. |
| `auth.refresh_tokens` | Table simple | `token_hash` La clé primaire localise le jeton. `user_id` facilite la recherche et la gestion des sessions utilisateur. |
| `ops.app_logs` | Sur `ts` par mois (RANGE), avec partition par défaut | `(service, ts DESC)` retrouve les journaux du service. Index partiels pour avertissements et erreurs, codes 401/403 et identifiants de trace renseignés. |
| `ops.purge_history` | Table simple | Clé primaire sur l’identifiant de nettoyage. |
| MongoDB `catalog.products` | Collection unique | Index par défaut `_id` et `product_id`, `sku`, `slug` uniques. Recherche textuelle sur nom, description et marque. Index composés catégorie-statut et statut-popularité pour les listes. L’index unique partiel `creation.requestId` évite les doublons. L’index partiel `creation.pending` repère les produits à confirmer. |
| MongoDB `catalog.counters` | Collection unique | `_id` L’index par défaut localise l’unique document compteur. |

## 3. Lakehouse

### 3.1 Stockage et organisation en quatre zones

**Figure 5 — Les quatre zones de MinIO et la quarantaine**

![Zones et contrôles](docs/architecture/report-images/market-lakehouse-zones.svg)

PostgreSQL et MongoDB servent les applications en ligne. Spark accède au stockage objet compatible S3 de MinIO. Le journal transactionnel de Delta Lake identifie les fichiers Parquet de chaque version de table et permet les fusions incrémentales, les validations cohérentes et la lecture de l’historique. MinIO héberge aussi quelques instantanés JSON et Parquet pour les écrans.

| Zone | Entrées et traitements | Exemples de résultats |
|----|----|----|
| `raw` | JDBC importe les tables PostgreSQL. Spark ingère les événements Kafka et extrait les champs des messages. | Six tables PostgreSQL et événements de commande, de stock et de clic. |
| `staging` | Suppression des doublons exacts, normalisation des champs, remplacement des courriels et maintien de l’état des flux. | Table clients avec `email_code` et états courants des commandes et du stock. |
| `curated` | Publication après contrôle des clés, relations, quantités et statuts. Les rejets vont en quarantaine. | Six tables métier prêtes pour l’analyse. |
| `consumption` | Calcul des indicateurs et publication des résultats destinés aux API. | Ventes brutes quotidiennes, remplissage, commandes horaires et alertes de stock. |

#### De la source aux indicateurs

| Étape | Outils et traitements | Conditions de publication et gestion des erreurs |
|----|----|----|
| Sources métier →`raw` | `postgres_to_raw.py` PySpark lit PostgreSQL via DataFrame JDBC et écrit en Delta. Trois traitements Spark Structured Streaming décodent les messages Kafka et enregistrent événements et offsets. | Création initiale puis, par clé primaire,`MERGE` met à jour les seules différences et insère les nouvelles lignes. Les flux utilisent des checkpoints. |
| `raw → staging` | Transformations DataFrame de PySpark. Normalisation des stocks et entrepôts, suppression des doublons exacts des commandes, lignes et paiements. Le traitement clients normalise le courriel et calcule `email_code`. En continu, staging conserve les états des commandes, paiements, stocks et sessions d’achat. | Écriture en Delta. Les doublons exacts peuvent être supprimés. Les conflits sur une clé métier relèvent des contrôles qualité. |
| `staging → curated` | PySpark détecte les clés en double par fenêtre, vérifie les liens clients et commandes par jointure et contrôle les champs obligatoires, valeurs, montants et quantités par expression. | Seules les données conformes sont publiées. Les rejets vont en quarantaine Delta. Selon les règles du traitement, le lot en erreur ne peut écraser la table officielle. |
| `curated → consumption` | PySpark calcule les ventes brutes par filtrage, jointure, regroupement et comptage distinct. Il agrège stocks et capacités et génère la synthèse JSON du lot. | Tables Delta et JSON pour Dashboard. Certains flux combinent raw et staging avec la référence du lot pour publier directement les résultats. |

MinIO organise les objets dans des compartiments (buckets) et des chemins partagés compatibles S3. Delta Lake associe les fichiers Parquet et le journal `_delta_log` pour suivre transactions, fichiers et versions. Il permet les validations atomiques, `MERGE` et la lecture des anciennes versions. Spark assure ingestion, transformation et agrégation. Les quatre zones du Lakehouse décrivent des étapes de stockage et de traitement. Les partitions mensuelles de PostgreSQL et les partitions Kafka répondent à des besoins différents.

#### Lecture des six tables

| Source | Clé métier | Règle de lecture à chaque exécution |
|----|----|----|
| `inventory.warehouses` | `warehouse_id` | Lecture complète et fusion par clé, sans filtre temporel. |
| `inventory.stock` | `product_id, warehouse_id` | Utilise `updated_at` pour détecter les modifications. |
| `orders.customers` | `customer_id` | Utilise `updated_at` pour détecter les modifications. |
| `orders.orders` | `order_id, created_at` | Utilise `updated_at` pour détecter les modifications. |
| `orders.order_items` | `order_id, line_no, order_created_at` | Un déclencheur maintient `updated_at`, enregistré à l’ingestion sous `source_changed_at`. |
| `payments.payments` | `payment_id` | Retenir la date la plus récente entre création, traitement et remboursement. |

Après le premier chargement complet, les cinq tables incrémentales utilisent la dernière modification visible dans Delta avec un chevauchement de **1 jour**. Les changements sont comparés puis fusionnés. Le filtre est défini dans le DataFrame Spark. L’optimiseur JDBC décide de son exécution à la source. Le nombre de lignes physiquement lues en base n’a pas été vérifié séparément. La fenêtre quotidienne définit la sélection. La fréquence dépend du déclenchement manuel de `lake-run`, sans planification nocturne.

### 3.2 Qualité et confidentialité des données

Avant l’écriture en `staging`, le traitement clients supprime les espaces en début et fin de courriel, passe en minuscules et calcule une empreinte SHA-256 avec un sel configuré localement. La colonne `email_code` remplace le courriel en clair. À courriel normalisé et sel identiques, le code reste stable. Les relations entre stocks et commandes utilisent les clés métier. Les courriels en clair de la zone brute et les autres données personnelles exigent toujours un contrôle d’accès.

Le traitement des stocks vérifie l’unicité du couple produit-entrepôt, les quantités, le plafond des réservations et la possibilité de calculer la capacité. Celui des clients contrôle les identifiants, codes et segments. Les lignes doivent avoir des quantités et montants valides et correspondre à une commande. Les paiements sont contrôlés sur le montant, le statut, l’idempotence et les dates de remboursement. En cas d’échec, le traitement consigne les rejets motivés et suspend l’actualisation selon les règles de publication.

| Test d’anomalie | Entrée | Résultat en quarantaine |
|----|----|----|
| Stock | Stock de 4, réservation de 8 | `RESERVED_EXCEEDS_QUANTITY` |
| Clients | `email_code = bad-code` | `INVALID_EMAIL_CODE` |
| Lignes de commande | Quantité nulle | `INVALID_QUANTITY` |
| Paiement | Montant nul | `INVALID_AMOUNT` |

Le catalogue indique la source, le responsable, le chemin de sortie et le moyen de consulter la date de mise à jour. Pour Delta, on consulte le dernier commit. Pour les JSON de Dashboard, on vérifie la modification de l’objet ou la génération de l’instantané. Ces dates permettent d’évaluer la fraîcheur des résultats affichés.

#### Principes de qualité et critères de publication par table

Les contrôles portent sur **la complétude, l’unicité, la validité, la cohérence des relations et des calculs et la confidentialité**. Les règles métier encadrent montants et quantités. Chaque anomalie reçoit un motif précis. Le lot écrit les rejets dans une table de diagnostic sans inventer de quantité ni corriger arbitrairement un montant.

| Objet | Contrôles |
|----|----|
| Entrepôts | Identifiant exploitable et capacité positive. Une anomalie sur le dénominateur bloque l’actualisation de l’indicateur. |
| Stock | Couple produit-entrepôt unique. Quantités et réservations renseignées et non négatives. Réservations limitées au stock physique. |
| Clients | Identifiant client présent et unique. `email_code` doit comporter 64 caractères hexadécimaux. Segment autorisé. |
| Commandes | Clé renseignée et unique, client existant, statut et canal autorisés, 1 à 50 lignes, montant non négatif en EUR, motif d’échec cohérent et date de mise à jour présente. |
| Lignes de commande | Clé triple renseignée et unique, commande existante, identifiant produit et nom historique valides, quantité de 1 à 99, prix unitaire positif, montant égal au produit du prix par la quantité. |
| Paiement | Identifiant et clé d’idempotence présents et uniques, commande associée, montant positif en EUR, moyen et statut valides, motif de refus et date de remboursement cohérents, formats valides des derniers chiffres de carte et du score de risque, date de création présente. |
| Événements en temps réel | Structure et champs des messages. Déduplication des relectures par identifiant d’événement ou clé métier. Anomalies isolées ou comptées comme événements invalides. |

#### Synthèse des mesures de qualité

| Élément | Résultats de recette |
|----|----|
| Stocks et entrepôts | Le lot valide 1 423 lignes de stock et 6 entrepôts. Le test avec 4 unités et 8 réservations est isolé pour le motif `RESERVED_EXCEEDS_QUANTITY`. |
| Courriel client | Les 20 000 clients franchissent staging et curated. Le code erroné du test est isolé pour le motif `INVALID_EMAIL_CODE`. |
| Commandes, lignes et paiements | La première ingestion compte respectivement 120 001, 180 947 et 120 000 lignes. Les tests à quantité ou montant nuls passent en quarantaine. |
| Alerte de capacité en direct | À 95 %, l’alerte se déclenche. Une capacité nulle est isolée et l’écran conserve 95 %. Un événement valide ramène le taux à 85 % et lève l’alerte. |

![Quarantaine dans MinIO](data/lakehouse/quality/images/quarantaine-console-minio.png)

*Figure 6 — Quarantaine dans MinIO lors de la recette du projet.*

#### Inventaire complet des sorties de production des quatre zones

Le classement suit les chemins de publication. Le catalogue référencé en annexe D indique les responsables, les dates de mise à jour et les chemins temporaires.

| Couche | Jeux de données ou groupes d’objets | Contenu |
|----|----|----|
| raw | `postgres/customers`, `order_items`, `orders`, `payments`, `stock`, `warehouses` | Copies Delta des six tables sources. |
| raw | `order-events`, `stock-events`, `click-events` | Événements Delta bruts des trois flux Kafka. |
| staging | `postgres/customers`, `order_items`, `orders`, `payments`, `stock`, `warehouses` | Six tables Delta après préparation. |
| staging | `orders-live`, `orders-paid-live`, `stock-live`, `shop-sessions` | Registres des commandes et paiements, état du stock et sessions d’achat. |
| curated | `postgres/customers`, `order_items`, `orders`, `payments`, `stock`, `warehouses` | Six tables validées. |
| curated | `quarantine/postgres/customers_invalid`, `order_items_invalid`, `orders_invalid`, `payments_invalid`, `stock_duplicate_keys`, `stock_invalid`, `warehouses_invalid` | Rejets des lots avec motifs par traitement. |
| consumption | `postgres/gross-sales-lines`, `gross-sales-daily`, `gross-sales-by-product-warehouse`, `gross-sales-reconciliation` | Détail des ventes brutes, agrégats quotidiens et par jour, produit et entrepôt, écarts de rapprochement. |
| consumption | `postgres/warehouse-fill`, `inventory-current` | Référence de capacité par lot et état courant des entrepôts en temps réel. |
| consumption | `overview/orders-hourly` et `overview/orders-hourly.json` | Évolution horaire des créations de commandes en Delta et JSON. |
| consumption | `overview/summary.json`, `orders-daily-live.json`, `stock-alerts.json`, `shop-activity.json` | Synthèse du lot, paiements en direct, ruptures, abandons de panier et pics de fraude. |
| consumption | `overview/stream-health/commandes.json`, `stock.json`, `clics.json` | Débit, retard ou erreurs et horodatage des flux commandes, stock et clics. |
| consumption | `catalog/data-catalog.json` | Catalogue opérationnel généré par le traitement de catalogage. |

### 3.3 Reproduction du lot, rapprochement indépendant et Time Travel

Depuis la racine du projet, exécuter `python3 market.py lake-run`. La commande importe les six tables dans l’ordre des dépendances, publie `staging` et `curated`, calcule le remplissage et les ventes brutes puis effectue un rapprochement indépendant. Le README détaille la préparation et le premier démarrage. Les secrets restent dans la configuration locale.

Lors de la recette, une requête SQL indépendante a calculé trois indicateurs bruts à partir des tables PostgreSQL. Nous les avons comparés à `gross-sales-daily` dans MinIO par date de paiement à Paris. **Aucun écart sur 181 jours pour 111 556 transactions, 6 921 242,31 € et 174 797 articles.** Ces chiffres proviennent du même lot de démonstration. Les transactions comptent les commandes distinctes. Les montants et quantités viennent des lignes. Le calcul brut conserve les commandes remboursées ultérieurement si la date de paiement initiale existe. Le projet calcule et rapproche les ventes brutes. L’API Paiement gère le statut de remboursement. Le calcul complet de Net Sales, Net Units Sold et Net Transactions reste à réaliser avec les montants remboursés, les quantités retournées et leur rattachement aux lignes.

L’exercice de lecture historique porte sur le stock Delta. La version 3 totalise 323 648 unités avant mise à jour, la version 4 en compte 323 673 après. Les options `versionAsOf` et `timestampAsOf` permettent de relire l’état antérieur si les fichiers sont conservés. Les résultats complets figurent dans `rapport-qualite-datalake.md`, `data_catalog.txt` et `time_travel_delta.txt`.

## 4. Microservices et API

### 4.1 Responsabilités et contrats

La boutique et le tableau de bord partagent une application Next.js. Le navigateur accède à la boutique, dont le serveur appelle les API via Traefik. Les contrats sont versionnés avec le projet. OpenAPI décrit les requêtes, réponses et rôles REST. Le schéma GraphQL définit les champs, les opérations et les droits du catalogue.

| Service | Interface et responsabilités |
|----|----|
| Commandes | REST. Création et consultation des commandes, coordination des prix, des réservations et des paiements. |
| Stock | REST. Lecture des stocks et entrepôts, réservation et libération des articles. |
| Paiement | REST. Traitement des règlements et enregistrement des succès ou échecs. |
| Catalogue | GraphQL. Recherche et gestion des produits. |
| Auth | REST. Émission et validation des jetons d’accès, gestion des rôles et sessions. |
| Dashboard API | REST. Indicateurs des ventes, stocks, flux et services. |

Après connexion, Auth renvoie un jeton d’accès. Next.js conserve le JWT utilisateur dans le cookie `HttpOnly` nommé `market_session`. Le serveur de la boutique identifie ainsi le client et soumet ses informations avec un jeton technique lors de la commande. Pour les données protégées du tableau de bord, il utilise le jeton de l’utilisateur courant afin d’appliquer ses rôles. Sur les routes contrôlées par la passerelle, un jeton invalide entraîne un code `401`. Le service renvoie `403` si les droits manquent. Traefik limite aussi le débit. Catalogue vérifie les droits par champ GraphQL.

#### Synthèse des contrats API

| Route | Entrées et sorties |
|----|----|
| `POST /v1/orders` | Client et lignes de produits avec prise en charge de `Idempotency-Key`. Une création réussie renvoie `201`. Le corps donne l’état métier de la commande. |
| `GET /v1/orders/{orderRef}` | Consultation d’une commande et de son état par numéro. |
| `POST /graphql` | `searchProducts`, `product` et autres requêtes et opérations de gestion. Le schéma définit les droits par champ. |
| `GET /api/v1/dashboard/summary` | Indicateurs de vente et de stock pour la journée de Paris. La passerelle et le service vérifient les identifiants. |

``` graphql
query MarketCatalogue {
  searchProducts(limit: 3) {
    items {
      productId
      priceCents
    }
  }
}
```

Les chemins REST portent la version `/v1`. GraphQL évolue par son schéma et ses champs compatibles. L’annexe B reprend les contrats originaux.

### 4.2 Saga, idempotence et tolérance aux pannes

Un achat implique la consultation des prix, la création d’une commande en attente, la réservation du stock et le paiement. Après un refus, Commandes demande à Stock de libérer la réservation puis enregistre l’échec. Cette transaction repose sur une compensation. La clé `Idempotency-Key` permet de rattacher les nouvelles tentatives réseau à la requête initiale et réduit le risque de doubler la commande, la réservation ou le paiement.

Catalogue utilise aussi une Saga à la création d’un produit. Il enregistre le produit en attente, demande à Stock de créer les lignes puis publie après confirmation. La même requête peut reprendre après une panne temporaire. Si Stock refuse explicitement, la compensation supprime le produit encore en attente. L’API Stock gère les variations de stock des produits existants.

Les appels entre services ont un délai maximal. Certaines erreurs temporaires autorisent un nombre limité de tentatives. Au seuil d’échecs consécutifs, le disjoncteur s’ouvre et les appels suivants échouent rapidement. Des requêtes de sondage déterminent quand le refermer. Le cloisonnement (Bulkhead) limite les appels simultanés par dépendance pour empêcher un service lent de monopoliser les ressources.

| Scénario testé | Observations |
|----|----|
| Arrêt de Paiement | Une fois le disjoncteur ouvert, la commande reçoit rapidement le code `503`. Les journaux indiquent deux refus en 246 et 258 ms. Les réservations ont été libérées. Après rétablissement, le sondage réussit et le disjoncteur se referme. |
| Paiement ralenti, 20 demandes | 10 paiements aboutissent. Le cloisonnement en refuse 10 et les réservations correspondantes sont annulées. |
| 200 consultations du stock en 1,5 s | 157 réponses avec le code `200` et 43 limitées avec le code `429`. Les requêtes reprennent ensuite normalement. |
| Test Locust via la passerelle | Pour cette charge, 1 002 requêtes, aucun échec, p50 de 64 ms, p95 de 470 ms et p99 de 630 ms. |

### 4.3 Supervision et contrôles de sécurité

Prometheus mesure la disponibilité des services et de la passerelle, le trafic, les 5xx, la distribution des latences et l’état du disjoncteur. Grafana affiche l’état technique. OpenTelemetry envoie les traces à Tempo via le Collector pour localiser le temps passé dans chaque service lors d’un achat. Environ 95 % des requêtes aboutissent dans le délai p95. Un p95 supérieur à une seconde pendant cinq minutes déclenche une alerte.

La recette couvre les jetons absents ou erronés et les rôles insuffisants malgré un jeton valide. Un rôle métier qui appelle la route d’observation réservée aux administrateurs reçoit `403`. Les résultats figurent dans `circuit_breaker.txt`, `bulkhead.txt`, `rate_limit.txt`, `load_test.txt`, `rbac_dashboard.txt` et `observabilite.txt`.

#### Tableaux Grafana et observations

| Tableau | Points de contrôle |
|----|----|
| Santé des services | Connectivité, trafic, 5xx, p95, disjoncteurs et cloisonnement. |
| Temps réel | File d’attente de l’outbox, publications réussies et échouées, fonctionnement du relais. |
| Traces et Kafka | Débit, retard de consommation et métriques des traces. Grafana Explore permet de retrouver une requête avec la source Tempo. |

Lors d’un test du dépôt, Prometheus a collecté les métriques de **11 cibles**. Tempo a retrouvé **21 spans sur 6 services** pour une commande, de Traefik à Auth, Commandes, Catalogue, Stock et Paiement. Docker Compose charge automatiquement les tableaux. En soutenance, ouvrir **Observabilité → Aller plus loin → Grafana** depuis Market Dashboard pour examiner les graphiques. Les preuves figurent en annexe C.

## 5. Traitement en temps réel

### 5.1 Origine et traitement des événements

Les relais des outbox métier publient les événements des commandes et des stocks. Les clics viennent du générateur de démonstration. Les messages Kafka sont encodés en JSON. Les schémas JSON du dépôt définissent la charge utile par événement et les champs communs, dont `event_id`, `event_type`, `event_version` et l’horodatage de survenue.

| Kafka Topic | Évolution métier | Sorties Spark |
|----|----|----|
| `market.orders.events` | Création, paiement réussi, annulation et refus | Commandes par heure, indicateurs du jour en direct et anomalies de paiement. |
| `market.stock.events` | Variation du stock | Remplissage courant des entrepôts, ruptures et seuils critiques. |
| `market.shop.clicks` | Visites, interactions produit et paniers simulés | Activité des sessions et abandons de panier. |

### 5.2 Fenêtres temporelles, retards et garanties de livraison

Spark utilise l’heure réelle de l’événement. Les commandes alimentent un graphique horaire. Les interactions d’achat sont regroupées par `session_id` et durée d’inactivité. Le watermark définit la tolérance au retard pour les calculs avec état. Les événements arrivés dans cette limite peuvent actualiser les résultats. Au-delà, le traitement peut les écarter. Pour les vérifications, on peut rejouer les messages pendant la rétention Kafka ou recalculer depuis les événements enregistrés.

Le checkpoint conserve la progression et les états associés. Pendant un arrêt, l’activité continue et l’outbox ou Kafka conserve les événements. Le traitement repart du dernier point enregistré. De l’outbox à Kafka, la livraison est garantie **au moins une fois**. La déduplication sur `event_id`, les clés métier et les écritures idempotentes évitent les doubles comptages. La cohérence des indicateurs est vérifiable. Les garanties dépendent de la rétention, de la disponibilité des checkpoints et de la logique d’écriture des consommateurs.

#### Définitions et fenêtres de calcul

Les commandes horaires comptent les événements `order_created`. Les commandes payées et le chiffre d’affaires du jour reposent sur `order_paid`. Les clics sont regroupés en sessions avec **20 minutes d’inactivité** et un **watermark de 10 minutes**. La détection des pics de fraude relie chaque refus à la création de la même commande. Elle signale tout client cumulant **au moins 3 refus en 15 minutes**.

### 5.3 Recette des flux en temps réel

- **Reprise après arrêt.** Arrêter le traitement des commandes, passer commande puis redémarrer depuis le checkpoint initial. Les journaux montrent la nouvelle commande dans le lot de reprise et le rapprochement des heures terminées avec PostgreSQL. Voir `checkpoint_coupure.txt`.
- **Alertes métier.** Le tableau de bord reçoit les stocks et les capacités. Les sessions de clics de visiteurs simulés illustrent l’abandon de panier. Les paiements illustrent les anomalies et les signaux de fraude. Voir `stock_stream_current.txt`, `stream_clics_usecases.txt` et `pic_de_fraude.txt`.
- **Supervision des flux.** Suivre débit, retard Kafka, erreurs et fraîcheur des instantanés. L’ouverture de la page confirme que l’API répond. L’horodatage et le retard permettent de vérifier que les résultats continuent à évoluer.

#### Mesure d’une alerte de fraude jusqu’au tableau de bord

Après lancement de `python3 market.py fraude`, le client de démonstration `CUS-0000001` a passé quatre commandes de **224 € chacune**. Paiement les a refusées en raison du plafond de 200 €. Le traitement des commandes a lu quatre événements `payment_refused`. Le traitement de l’activité d’achat a publié **une alerte CRITIQUE pour quatre refus** dans `consumption/overview/shop-activity.json`. L’API Dashboard a ensuite renvoyé HTTP 200 avec cette alerte. Elle est visible dans **Vue d’ensemble → Paniers abandonnés et fraude → Pics de fraude**.

Les journaux de cet essai indiquent **13 événements ingérés, aucun retard et environ 0,13 événement/s sur la dernière minute**. Lors d’un autre essai, nous avons forcé l’arrêt de `stream-orders`. La commande `ORD-00130038`, créée pendant l’interruption, a été comptabilisée après reprise. Le rapprochement de l’heure en cours donne **4 pour Spark et 4 pour PostgreSQL**.

## 6. Recette, difficultés et arbitrages

### 6.1 Livraison et reproduction

Docker Compose définit les conteneurs, réseaux et dépendances. Une fois l’environnement local préparé, lancer `python3 market.py up`. La commande `python3 market.py lake-run` exécute les lots et le rapprochement. Consulter les flux avec `python3 market.py live --etat`. Docker doit fonctionner et les fichiers locaux de configuration et de mots de passe doivent être prêts. Les mots de passe et clés privées de signature restent hors de Git. La CI vérifie notamment les contrats et les bases. La démonstration locale couvre le parcours métier, les résultats et la reprise.

Le dépôt fournit les contrats OpenAPI et GraphQL, les définitions Kafka, les scripts SQL, le catalogue de données, le rapport qualité et les étapes de soutenance. Une exécution de bout en bout dans `e2e.txt` compte **138 tests réussis et 1 ignoré**. Le scénario ignoré concerne l’administrateur, qui accède déjà à tous les onglets testés. Les valeurs illustrent chaque exécution. Après régénération des données dans un autre environnement, vérifier les règles métier et les résultats des tests.

### 6.2 Difficultés et arbitrages

| Difficulté | Solution et limites |
|----|----|
| Évolution simultanée des API, de Kafka et du lac en équipe | Coordination par branches GitLab, demandes de fusion et contrats versionnés. Vérification des champs, du déploiement et des régressions à l’intégration. |
| Écriture réussie sans émission du message | L’outbox transactionnelle et son relais limitent l’effet des pannes Kafka sur les commandes au prix de nouvelles tentatives et d’une supervision accrue. |
| Double comptage en relecture et retard possible de l’heure courante | Déduplication par événement et clé métier, rapprochement des fenêtres closes avec PostgreSQL et affichage de la fraîcheur. |
| Données personnelles dans les tables analytiques | Pseudonymisation des courriels avant staging. Accès restreint à raw et protection des empreintes et autres données personnelles. |
| Limites des transactions et compensations | Transactions dans chaque base. Commandes, Stock et Paiement conservent leurs états respectifs. La Saga compense les échecs entre services, vérifiés par des exercices de panne. |
| Indicateurs bruts et nets | Les indicateurs bruts et leur rapprochement indépendant sont livrés. Les indicateurs nets exigent montants remboursés, quantités retournées et lignes concernées. Le seul statut d’un paiement remboursé ne suffit pas. |
| Démonstration locale et production | Priorité à la reproductibilité locale et à la soutenance. Les essais de charge et de reprise dans un environnement illustrent le comportement. Capacité de production et disponibilité à long terme restent à valider. |

### 6.3 Correspondance avec les livrables du cours

| Attentes pédagogiques | Éléments du rapport |
|----|----|
| Modèle, scripts de création et ADR des bases | Chapitre 2, figure 4, annexe A et une ADR par base PostgreSQL et MongoDB. |
| Index, partitions, sauvegarde, restauration, rôles et transactions | Chapitre 2 et annexe C pour EXPLAIN, les restaurations et le retour arrière. |
| Lots et flux, quatre zones, catalogue, qualité, pseudonymisation et historique | Chapitre 3, figures 5 et 6, annexes C et D. |
| Microservices, REST, GraphQL, passerelle et résilience | Chapitre 4, figures 1 à 3, annexes B et C. |
| Tableaux techniques, journaux, Prometheus et OpenTelemetry | Tableaux et vérification des traces au chapitre 4 et en annexe C. |
| Kafka, fenêtres Spark, état, watermark, alertes métier, checkpoints et retard | Chapitre 5 et annexe C. |
| Démarrage en une commande, configuration versionnée, CI et secrets | Chapitre 6 et annexe B. Le README présente l’installation et l’utilisation. |

## Index des annexes techniques

Les fichiers complets se trouvent dans le dépôt GitLab de Market. Les chemins ci-dessous sont relatifs à la racine du projet.

| Annexe | Fichiers et répertoires |
|----|----|
| A · Création des bases | Scripts PostgreSQL et MongoDB / [`data/postgres/init/`](data/postgres/init/) / [`data/mongodb/init/`](data/mongodb/init/) |
| B · Contrats et déploiement | [`contracts/openapi/`](contracts/openapi/) et [`contracts/graphql/`](contracts/graphql/) / [`.gitlab-ci.yml`](.gitlab-ci.yml) et [`docker-compose.yml`](docker-compose.yml) / [`observability/grafana/dashboards/`](observability/grafana/dashboards/) |
| C · Recette et qualité | Mesures, plans SQL et journaux dans [`docs/evidence/`](docs/evidence/) / Contrôles du lac dans [`data/lakehouse/quality/rapport-qualite-datalake.md`](data/lakehouse/quality/rapport-qualite-datalake.md) |
| D · Catalogue | [`data/lakehouse/catalog/datasets.json`](data/lakehouse/catalog/datasets.json) / [`docs/evidence/data_catalog.txt`](docs/evidence/data_catalog.txt) / Instantané du 16 décembre 2026 à 13 h 02 UTC. |
