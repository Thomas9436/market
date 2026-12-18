# ADR-016 — Chiffres du jour en temps réel : socle batch + flux `order_paid`, dédoublonnés sur `order_id`

- **Statut :** acceptée
- **Date :** 2026-12-11
- **Volet :** 4 (temps réel), avec un pied dans le volet 2 (Lakehouse)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-012](ADR-012-stock-temps-reel-watermark.md) (socle batch + flux, pour le stock),
  [ADR-013](ADR-013-releve-horaire-des-commandes.md) (registre en insertion seule, rapprochement),
  [ADR-006](ADR-006-kafka-outbox-evenements.md) (outbox, livraison « au moins une fois »)

## Contexte

L'encadré **« Chiffres du jour »** de la Vue d'ensemble (commandes, chiffre d'affaires, panier moyen,
taux de rupture) est le premier écran de la démonstration. Le sujet le décrit alimenté par
« Kafka → Spark Streaming ». Jusqu'ici, il venait pourtant du **batch** (`overview_summary.py`,
`python market.py lake-run`). Conséquence : une commande passée pendant la démo n'y apparaissait
jamais, et le jour courant affichait 0 tant que personne ne relançait le batch.

Passer simplement au flux ne suffit pas :

- les **120 000 commandes du jeu de données** sont écrites en base par le générateur, **sans outbox** :
  elles n'existent pas dans Kafka. Le jour de la démo, « aujourd'hui » contient des commandes du seed
  (jusqu'à l'heure du `seed`) et des commandes passées par les services (après) ;
- le **chiffre d'affaires** se compte au **paiement**, pas à la création : c'est la définition du
  batch (`gross_sales_postgres.sql` : paiements `AUTHORIZED` ou `REFUNDED`), et l'écran ne doit pas
  changer de définition selon la source.

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| A. Flux seul (`order_paid`) | Simple, 100 % Kafka | Faux le jour d'un `seed` : les commandes générées manquent |
| B. Batch seul, relancé souvent | Rapproché, déjà écrit | Pas du temps réel ; un `lake-run` coûte plusieurs minutes |
| C. Lire PostgreSQL à chaque affichage | Toujours juste | Contourne le Lakehouse et le flux ; le BFF n'a aucun droit SQL (moindre privilège) |
| **D. Socle batch ∪ flux, dédoublonnés sur `order_id`** | Juste quel que soit l'ordre seed / batch / flux ; temps réel ; rejouable | Deux sources à expliquer |

## Décision

**Option D**, sur le modèle du stock (ADR-012) :

1. Le job `orders_stream_overview.py` lit `order_created` **et** `order_paid` dans `raw/order-events/`
   (watermark 10 min sur `occurred_at`, dédoublonnage `event_id`). Les paiements vont dans un second
   registre en **insertion seule**, `staging/orders-paid-live/`. Au premier passage, ce registre est
   **amorcé depuis `raw`** : les paiements déjà derrière le checkpoint ne sont pas perdus.
2. Le relevé `consumption/overview/orders-daily-live.json` est **recalculé** à chaque micro-lot :
   `consumption/postgres/gross-sales-lines/` (socle batch, une ligne par commande payée) **∪** le
   registre des paiements, **sans doublon sur `order_id`** (le flux fait foi pour une commande qu'il
   connaît). Rejouer le topic ou relancer le batch ne change donc aucun chiffre. Le jour est celui de
   Paris, le panier moyen est arrondi **une fois**, par le job.
3. Le relevé est **rapproché de PostgreSQL jour par jour**, toutes les 5 minutes, avec **la requête du
   batch** (montée en lecture seule dans le conteneur, pas recopiée). Les 7 derniers jours révolus
   doivent coïncider : commandes, chiffre d'affaires, unités. Le jour en cours est comparé pour
   information. **Le résultat est publié avec le relevé et affiché à l'écran.**
4. Le **taux de rupture** et les **entrepôts saturés** viennent du flux de stock. Ils sont publiés dans
   le même objet que les alertes (`stock-alerts.json`), avec les définitions du batch : les deux
   encadrés ne peuvent pas se contredire.
5. Le BFF préfère ces deux relevés et **retombe sur le batch** (`summary.json`) s'ils manquent.
   `sources` (contrat `dashboard.v1.yaml`) dit, bloc par bloc, d'où vient le chiffre. `generatedAt`
   est la date du **plus ancien** relevé utilisé.

### Pourquoi un écart ne stoppe pas le job (contrairement au relevé horaire)

Un écart sur les ventes par jour peut venir d'un **socle batch périmé** (`seed --force` sans
`lake-run`) ou d'une **incohérence réelle de la base**. Exemple trouvé en développement :
`ORD-00130022` est `PAID` dans `orders.orders`, son `order_paid` est dans Kafka, mais il n'a **aucune
ligne** dans `payments.payments`. Le batch, qui part des paiements, ne la voit pas ; le flux, qui part
des événements, la compte. Arrêter le job ferait tomber l'écran en pleine démonstration. Le rendre
**visible** est plus utile : l'écart est publié, nommé à l'écran, et la commande en cause se retrouve
en une requête.

## Conséquences

- Une commande passée sur la boutique apparaît dans « Chiffres du jour » **sans rien relancer** : en
  quelques dizaines de secondes sur une machine peu chargée, davantage quand les six JVM Spark se
  partagent le processeur avec le reste de la plateforme. L'écran relit les relevés toutes les 15 s.
- La preuve est à l'écran : « ✓ Rapproché de PostgreSQL : les jours révolus coïncident ».
- `python market.py lake-run` reste utile : il rafraîchit le socle et sert de repli si les flux sont
  arrêtés.
- Coût : un second registre Delta et une lecture JDBC toutes les 5 minutes (rôle `svc_batch`, lecture
  seule).
