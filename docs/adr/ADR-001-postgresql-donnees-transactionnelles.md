# ADR-001 — PostgreSQL pour les commandes, le stock et le paiement

| | |
|---|---|
| **Statut** | Acceptée — 23/10/2026 |
| **Volet** | 1 · Stockage des données (SQL & NoSQL) |
| **Remplace / remplacée par** | — |

## Contexte

Les services **Commandes**, **Stock** et **Paiement** manipulent de l'argent et des quantités physiques.
Une commande touche trois services et doit s'enregistrer **en entier ou pas du tout**. Une erreur de
stock se paie immédiatement : un produit vendu qui n'existe plus, c'est un client déçu et un remboursement.

Contraintes chiffrées (hypothèses Market, à l'échelle du prototype) :

| Dimension | Valeur |
|---|---|
| Volume | ~700 commandes/jour en moyenne, ×10 en pic (soldes, Black Friday) ; 120 000 commandes sur 6 mois dans le jeu de démo |
| Lecture / écriture | Écritures courtes et nombreuses (OLTP) ; lectures par client, par date, par produit |
| Exactitude | **Forte** : aucune survente, aucun paiement en double, montants exacts au centime |
| Coût | Open source, tourne sur un poste étudiant (Docker, 1 Go de RAM) |

## Options étudiées

| Option | Points forts | Points faibles |
|---|---|---|
| **PostgreSQL 16** | ACID complet, transactions multi-tables, contraintes `CHECK`/`FK`, partitionnement natif, index partiels/BRIN, rôles et droits fins par schéma, très bien outillé (pg_dump, pg_stat_statements, exporter Prometheus) | Mise à l'échelle en écriture surtout verticale ; le sharding demande une extension (Citus) |
| MySQL 8 | ACID (InnoDB), très répandu | Pas d'index partiels, `CHECK` récents et moins riches, schémas = bases (isolation par service moins fine), pas de types `ENUM` réutilisables |
| MongoDB | Schéma souple, montée en charge horizontale | Transactions multi-documents plus lourdes et plus lentes ; pas de contrainte d'intégrité côté base : la survente doit être empêchée par le code seul |
| Cassandra | Écritures massives, haute disponibilité (AP) | Cohérence **à terme** : deux réservations simultanées du dernier article peuvent réussir toutes les deux ; pas de transaction |

## Décision

**PostgreSQL 16**, avec **un seul serveur**, **une base `market`**, et **un schéma + un rôle par service**
(`orders`, `inventory`, `payments`, `auth`, plus `ops` pour les logs).

Raisonnement **CAP** : pour ces trois domaines on choisit **C (cohérence)** plutôt que A. En cas de panne,
mieux vaut refuser une commande pendant quelques secondes que vendre un article inexistant ou encaisser deux
fois. Les besoins de disponibilité et de souplesse sont traités ailleurs : catalogue dans MongoDB (ADR-003),
flux temps réel dans Kafka (volet 4).

Choix de conception qui découlent de la décision :

1. **Isolation par service** — chaque rôle (`svc_orders`…) n'a de droits que sur son schéma ; vérifié par
   `data/postgres/tests/verify.sql` (`svc_payments` ne peut pas lire `orders.orders`). Pas de clé étrangère entre
   schémas : `product_id` et `order_id` sont des **liens logiques** vérifiés par le code (appel d'API).
2. **Intégrité dans la base, pas seulement dans le code** — `CHECK (reserved <= quantity)` rend la survente
   impossible même en cas de bug ; machine à états des commandes par trigger (une commande `DELIVERED` ne
   revient pas à `PENDING`) ; format bcrypt imposé sur les mots de passe.
3. **Montants en centimes (`INTEGER`)** — aucune erreur d'arrondi de flottant.
4. **Partitionnement mensuel** de `orders` et `order_items` (co-partitionnées) et **journalier** de
   `ops.app_logs` — les requêtes « du jour » ne lisent qu'une partition ; archiver ou purger = `DROP` d'une
   partition, instantané et sans fragmentation.
5. **Indexation guidée par les écrans** — composite `(customer_id, created_at DESC)` pour l'historique
   client (×40 à ×60 mesuré), `(product_id, order_created_at)` pour les ventes d'un produit (×15 à ×25), index **partiel**
   pour les produits en tension (4,5× plus petit), **BRIN** sur les colonnes de temps des journaux
   (24 kB pour 27 MB de données). Preuves : `docs/evidence/explain_demo.txt`.
6. **Idempotence et saga en base** — table `orders.idempotency_keys`, contrainte `UNIQUE (order_id,
   product_id, warehouse_id)` sur les réservations, `UNIQUE` sur la clé d'idempotence des paiements.
   **Transactional outbox** (`orders.outbox`) pour publier vers Kafka sans perdre d'événement.
7. **Bulkhead et timeout côté base** — `CONNECTION LIMIT` et `statement_timeout` différents par rôle :
   un service qui s'emballe ne peut pas saturer le serveur pour les autres.

## Conséquences

**Ce que ça apporte** : des données toujours justes, des garanties vérifiées automatiquement (25 tests
d'invariants en CI), une isolation par service démontrable au jury, des performances mesurées.

**Ce que ça coûte** :
- Pas de jointure entre services : le nom courant d'un produit s'obtient par l'API Catalogue. On garde
  toutefois un `product_name_snapshot` dans la ligne de commande (le nom **au moment de l'achat** a une
  valeur juridique, comme sur une facture).
- La clé primaire d'une table partitionnée doit contenir la clé de partition : `(order_id, created_at)`.
  Chercher une commande par son seul identifiant lit l'index de chaque partition (≈ 17 petites lectures,
  < 1 ms) ; acceptable, et l'API passe la date quand elle la connaît.
- Les partitions doivent exister à l'avance : `orders.ensure_monthly_partitions()` est appelée chaque mois
  par le batch Spring ; une partition `DEFAULT` sert de filet et un test vérifie qu'elle reste vide.

**Risques et plan B** :

| Risque | Parade |
|---|---|
| Serveur unique = point de défaillance | Sauvegarde `pg_dump` testée par restauration automatique (`restore-test`) ; `wal_level=replica` déjà actif pour ajouter une **réplique en streaming** (bascule) |
| Lectures analytiques lourdes qui ralentissent l'OLTP | Elles ne passent pas par PostgreSQL : export vers le Lakehouse (volet 2) ; à défaut, **réplique en lecture** |
| Croissance au-delà d'un serveur | 1) serveur plus puissant, 2) répliques en lecture, 3) un serveur par service (le découpage en schémas rend la séparation triviale), 4) Citus si un seul domaine dépasse un serveur |

## Sauvegarde et restauration

- `pg_dump -Fc` (compressé) + `pg_dumpall --globals-only` (rôles), rotation sur 7 fichiers, somme SHA-256.
- **Restauration testée** : `python market.py restore-test` restaure dans une base temporaire et compare le
  nombre de lignes de **chaque** table et trois agrégats métier (CA total, stock total, montants payés).
- Cible en production (non déployée ici) : sauvegarde physique continue (WAL archiving / pgBackRest) pour une
  restauration à la seconde près (**PITR**), RPO ≈ 1 min, RTO < 30 min.
