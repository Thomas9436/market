# Questions probables du jury — et nos réponses

Chaque réponse tient en une ou deux phrases, puis renvoie à **une preuve qu'on peut rejouer** (une
commande, un fichier de `docs/evidence/`, une fiche de décision). Règle : on ne répond jamais « on
pourrait », on montre ce qui existe ; si ça n'existe pas, on le dit et on dit pourquoi.

> Premier jet préparé à partir des ADR et des preuves du dépôt : **à relire et compléter par
> l'équipe**, en particulier la répartition « qui répond à quoi ».

## Les questions « pourquoi pas… » (écarts assumés)

| Question | Réponse courte | Preuve |
|---|---|---|
| Pourquoi PySpark et pas Spring Batch, comme demandé ? | Spark est déjà imposé pour le streaming : faire passer les mêmes données par deux moteurs multiplie les sources d'écart entre l'écran et le lac, sans rien démontrer de plus sur le volet 2. Écart assumé et écrit. | [ADR-010](../adr/ADR-010-pyspark-pour-le-batch.md) |
| Pourquoi pas Keycloak ? | Un `auth-service` maison émet des JWT RS256 de 15 min et publie sa JWKS ; Traefik l'appelle en ForwardAuth. Moins de pièces mobiles pour la même garantie : 401 à la gateway, 403 dans chaque service, jeton revérifié partout. | [ADR-005](../adr/ADR-005-traefik-gateway.md), `python market.py rbac-demo` |
| Pourquoi un seul front et pas deux ? | Une connexion, un design system, un conteneur ; et le RBAC se démontre par l'usage normal : le même écran ouvert par deux rôles ne montre pas la même chose. | [ADR-011](../adr/ADR-011-front-unique-boutique-et-dashboard.md) |
| Pourquoi pas d'iframe Grafana dans l'application ? | La page appellerait Grafana sans passer par la gateway, ce que nos règles interdisent. Les courbes de l'onglet Observabilité sont lues dans Prometheus par le BFF ; Grafana est à un clic. | onglet Observabilité, `GET /v1/dashboard/services/timeseries` |
| Pourquoi pas Kubernetes ? | Consigne : tout en local, une commande. Les conteneurs sont sans état et ont des healthchecks : la cible Kubernetes est décrite dans le dossier, pas déployée. | [ADR-002](../adr/ADR-002-environnement-local-et-secrets.md) |
| Et RabbitMQ ? | Bonus non réalisé, choix de priorité : Kafka couvre les événements rejouables, ce qui était obligatoire. | README, section « Où en est le projet » |

## Volet 1 — Stockage

| Question | Réponse courte | Preuve |
|---|---|---|
| Pourquoi PostgreSQL pour commandes, stock, paiement ? | On choisit la **cohérence** (C de CAP) : mieux vaut refuser une commande quelques secondes que vendre un article inexistant ou encaisser deux fois. | [ADR-001](../adr/ADR-001-postgresql-donnees-transactionnelles.md) |
| Et MongoDB pour le catalogue ? | Les caractéristiques changent d'une catégorie à l'autre (un téléviseur n'a pas de pointure). Schéma souple, mais **validé** par JSON Schema ; même `product_id` entier que PostgreSQL. | [ADR-003](../adr/ADR-003-mongodb-catalogue.md), `python market.py verify-catalog` |
| Un service peut-il lire la base d'un autre ? | Non : un schéma et un rôle PostgreSQL par service, sans droit sur les autres schémas, et aucune clé étrangère entre services. Les liens (`product_id`…) sont vérifiés par appel d'API. | `python market.py verify` (28 invariants) |
| Une commande peut-elle être à moitié écrite ? | Non : en-tête, lignes et événement outbox sont dans la même transaction. | `docs/evidence/order_rollback.txt` |
| Vos index servent-ils à quelque chose ? | `EXPLAIN ANALYZE` avant/après : historique d'un client de ~11 ms à ~0,4 ms avec l'index composite `(customer_id, created_at DESC)`. | `python market.py explain` → `explain_demo.txt` |
| Pourquoi partitionner les commandes par mois ? | Les requêtes sont presque toujours bornées dans le temps : PostgreSQL élague les partitions hors période, et la purge devient un `DROP` de partition. | `explain_demo.txt` (élagage visible) |
| Avez-vous **testé** la restauration ? | Oui, des deux bases : sauvegarde, restauration dans une base temporaire, comparaison table par table, index et options compris. | `python market.py restore-test` |

## Volet 2 — Data Lake

| Question | Réponse courte | Preuve |
|---|---|---|
| Quelle différence entre vos quatre zones ? | `raw` = tel que reçu, jamais corrigé ; `staging` = nettoyé, dédoublonné, **courriel pseudonymisé** ; `curated` = validé, lignes rejetées en quarantaine ; `consumption` = prêt à servir aux écrans. Les règles sont **des contrôles exécutés** par les jobs, pas des intentions. | [ADR-004](../adr/ADR-004-minio-delta-lake-quatre-zones.md), onglet Logistique → « Le Lakehouse derrière cet onglet » |
| Montrez-moi le time-travel. | Chaque écriture Delta crée une version ; on relit la version d'avant avec `versionAsOf`. L'onglet Logistique liste les versions lues dans le `_delta_log`. | `python market.py time-travel` → `time_travel_delta.txt` |
| Que se passe-t-il avec une ligne invalide ? | Elle part en quarantaine (`curated/quarantine/...`) avec sa raison (`error_reason`). Si un contrôle échoue, le job **s'arrête** et `curated` garde sa version précédente : on ne publie jamais une table douteuse. | [ADR-004](../adr/ADR-004-minio-delta-lake-quatre-zones.md), [rapport qualité](../../data/lakehouse/quality/rapport-qualite-datalake.md) |
| Où est le catalogue de données ? | `datasets.json` (description, source, responsable, données personnelles) écrit à la main ; la **fraîcheur est mesurée** par `data_catalog.py`, qui alerte si une table publiée n'a pas de fiche. | `python market.py catalog`, onglet Logistique |
| Batch et streaming, ça ne donne pas deux chiffres différents ? | Même définition partout (une vente = une commande payée, datée du paiement), et **rapprochement automatique avec PostgreSQL** : un écart sur un jour révolu arrête le job. | ligne « ✓ Rapproché de PostgreSQL » de la Vue d'ensemble, [ADR-016](../adr/ADR-016-chiffres-du-jour-en-temps-reel.md) |

## Volet 3 — Plateforme et API

| Question | Réponse courte | Preuve |
|---|---|---|
| Qu'est-ce que « contract-first » chez vous ? | Le contrat OpenAPI/GraphQL est chargé au démarrage du service et valide entrées et sorties ; les rôles (`x-required-roles`) sont lus dedans. Le BFF du dashboard **refuse de démarrer** si une route n'est pas au contrat. | `contracts/`, `bash ci/check-contracts-rbac.sh` |
| Montrez la saga. | Prix au Catalogue → réservation au Stock → paiement → si refus, **le stock est rendu**. | `ci/tests/e2e/test_saga.py`, démo > 200 € |
| Et si on clique deux fois sur « Commander » ? | `Idempotency-Key` créée une fois par passage en caisse : le rejeu renvoie la même commande. | `test_boutique.py` (rejeu du même passage) |
| Montrez le circuit breaker ouvert. | Paiement arrêté : après les échecs, le circuit s'ouvre, les commandes sont refusées en ~250 ms au lieu de ~5 s, puis il se referme au redémarrage. | `python market.py circuit`, badge dans l'onglet Observabilité |
| Et le bulkhead ? | 10 appels simultanés au paiement au plus : les suivants sont refusés tout de suite au lieu de s'empiler. | `python market.py bulkhead` |
| Comment tenez-vous la charge ? | Locust par la gateway, avec de vraies commandes : 1 002 requêtes, 0 échec, p95 470 ms, p99 630 ms. | `python market.py charge` → `load_test.txt` |
| Où est le 401, où est le 403 ? | 401 à la gateway (ForwardAuth), 403 **dans le service**, y compris par champ GraphQL. Masquer un onglet n'est pas le contrôle : l'URL forcée renvoie 403. | `python market.py rbac-demo`, `test_rbac.py` |

## Volet 4 — Temps réel

| Question | Réponse courte | Preuve |
|---|---|---|
| Comment l'événement arrive-t-il dans Kafka sans perte ? | Motif **outbox** : l'événement est écrit dans la transaction métier, puis relayé. Kafka arrêté, la commande est acceptée ; au redémarrage, tout part. | `python market.py outbox-demo` |
| Exactly-once ? | Bout en bout : livraison **au moins une fois** + déduplication sur `event_id` + `MERGE` idempotent et registres en insertion seule. Le résultat publié ne compte jamais deux fois. | [ADR-012](../adr/ADR-012-stock-temps-reel-watermark.md), `stream-orders --rejeu` |
| À quoi sert le watermark ? | Il borne l'état gardé en mémoire : un événement en retard de plus de 10 min sur `occurred_at` n'est plus attendu. | ADR-012, ADR-013 |
| Arrêtez le job en pleine démo. | Arrêt brutal (SIGKILL), commande pendant la coupure, relance : reprise au **checkpoint**, rien de perdu ni compté deux fois (environ 3 min sous trafic ; suivre la commande dans l'onglet Commandes en attendant). | `python market.py live --coupure` |
| Quel cas d'usage ? | Quatre : rupture proche, entrepôt saturé, **panier abandonné** (fenêtre de session de 20 min) et **pic de fraude** (fenêtre glissante de 15 min, ≥ 3 refus). | [ADR-014](../adr/ADR-014-cas-usage-temps-reel-boutique.md), `python market.py fraude 4` |
| Comment savez-vous qu'un flux est en retard ? | Messages publiés vs ingérés, retard, débit et messages hors contrat publiés par chaque job ; une règle Prometheus alerte si un relevé n'est plus republié. | onglet Observabilité → « Flux Kafka » |

## Transverse

| Question | Réponse courte | Preuve |
|---|---|---|
| Qu'est-ce qui tourne à chaque commit ? | Lint des contrats, matrice RBAC, tests unitaires et d'intégration, invariants PostgreSQL/MongoDB, restauration. Les 158 tests de bout en bout sont joués en local avant chaque fusion (trop lourds pour le runner partagé). | `.gitlab-ci.yml`, `python market.py e2e` |
| Où sont les mots de passe ? | Nulle part dans Git : `secrets/SECRETS.md` (ignoré) → `.env`. | [ADR-002](../adr/ADR-002-environnement-local-et-secrets.md) |
| Les chiffres affichés sont-ils écrits à la main ? | Non : chaque panneau dit sa source (job, fichier, date). Les données sont générées avec une graine fixe, puis tout passe par les vraies bases, API et flux. | légende « source » de chaque panneau |
