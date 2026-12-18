# ADR-014 — Cas d'usage temps réel : fenêtre de session pour le panier abandonné, fenêtre glissante pour le pic de fraude

- **Statut :** acceptée
- **Date :** 2026-12-10
- **Volet :** 4 (temps réel)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-006](ADR-006-kafka-outbox-evenements.md) (outbox, livraison « au moins une fois »),
  [ADR-012](ADR-012-stock-temps-reel-watermark.md) (rupture proche et entrepôt saturé),
  [ADR-013](ADR-013-releve-horaire-des-commandes.md) (registre dédoublonné puis relevé recalculé)

## Contexte

Le volet 4 demande **au moins un cas d'usage** visible dans le dashboard, parmi « rupture proche »,
« pic de fraude » et « panier abandonné ». La rupture proche était déjà livrée par le flux de stock
(ADR-012). Restaient les deux autres, et ils posent un problème que les précédents n'avaient pas.

**Un panier abandonné n'est pas un événement, c'est une absence.** Aucun message ne dit « ce
visiteur renonce ». Ce qu'on observe, c'est une session qui a ajouté au panier puis qui s'arrête. On
ne peut donc rien conclure à la réception d'un message : il faut attendre, et décider que la session
est finie.

**Un refus de paiement isolé n'est pas une fraude.** `payment-service` refuse par règle métier
au-dessus de 200 € : un refus est un comportement normal du système. Ce qui est anormal, c'est une
**rafale** de refus sur un même client.

Par ailleurs le topic `market.shop.clicks` était déclaré depuis l'étape 5 mais personne n'y écrivait.
Le BFF de `ui/shop/` publie les clics d'un **vrai** visiteur, ce qui ne suffit pas à montrer un cas
d'usage : il faudrait des centaines de sessions pour qu'un taux d'abandon ait un sens.

## Options étudiées

### Panier abandonné

| Option | Pour | Contre |
|---|---|---|
| **Fenêtre de session (`session_window`) + watermark** (retenue) | C'est exactement la notion métier : les clics d'un visiteur se regroupent tant qu'ils sont espacés de moins de 20 min, et la fenêtre se ferme d'elle-même. Le watermark autorise Spark à **oublier** l'état — sans lui il faudrait garder toutes les sessions depuis le premier jour | Une session encore ouverte n'est pas jugée : le verdict arrive avec jusqu'à 30 min de retard (inactivité + watermark) |
| Fenêtre fixe d'une heure | Simple, déjà utilisée pour le relevé horaire | Un visiteur à cheval sur deux heures compterait deux fois, et un ajout au panier à 10 h 59 serait « abandonné » à 11 h 00 — faux |
| Requête SQL périodique sur les paniers | Pas de streaming à écrire | Il n'existe **aucune table de paniers** : le panier vit dans le `localStorage` du navigateur (ADR-009). La donnée n'existe que dans le flux de clics |
| Délai côté boutique (minuteur dans le navigateur) | Verdict immédiat | Un onglet fermé ne déclenche rien, et la règle serait dans le front, donc inauditable et contournable |

### Pic de fraude

| Option | Pour | Contre |
|---|---|---|
| **Fenêtre glissante par client sur les refus de paiement** (retenue) | Détecte la rafale (3 refus en 15 min pour le même client) et non le refus isolé ; recalculée depuis `raw/order-events/`, donc identique quel que soit le nombre de rejeux | Une même rafale apparaît dans plusieurs fenêtres glissantes : il faut n'en garder qu'une par client, sinon le dashboard affiche trois fois la même alerte |
| Seuil sur le `risk_score` d'un paiement | Déjà en base | Ce n'est pas du temps réel ni un pic : c'est la décision unitaire que `payment-service` prend déjà |
| Fenêtre fixe de 15 min | Un seul résultat par client, pas de doublon à écarter | Trois refus à 14 h 58, 14 h 59 et 15 h 01 ne seraient **jamais** détectés : la rafale serait coupée en deux fenêtres |

## Décision

**Un producteur de trafic** — [`data/streaming/event-producer/`](../../data/streaming/event-producer/)
— fabrique des parcours complets (`page_view` → `product_view` → `add_to_cart` → éventuel
`checkout_start`) et les publie sur `market.shop.clicks`, clé de partition `session_id`. Graine fixe
`42`, comme `data/generator/` : le même trafic partout. Une commande : `python market.py clics`.

Règle que ce producteur s'impose : il **annonce** le nombre de paniers abandonnés qu'il vient de
créer, en appliquant lui-même la règle de fermeture de Spark. Un simulateur qui ne prédit rien ne
prouve rien — le job doit retrouver exactement ce chiffre.

**Deux jobs** ([`data/streaming/spark-jobs/`](../../data/streaming/spark-jobs/README.md)) :

1. **`clicks_kafka_to_raw.py`** : Kafka → `raw/click-events/`. Comme ses deux jumeaux, il ne juge
   rien et ne déduplique rien : la zone `raw` garde ce que Kafka a livré, doublons compris.
2. **`shop_stream_usecases.py`** : `raw/click-events/` → `staging/shop-sessions/` →
   `consumption/overview/shop-activity.json`.
   - **`session_window(occurred_at, "20 minutes")`** par `session_id` : l'**état** du volet 4 ;
   - **watermark de 10 minutes sur `occurred_at`** (heure du clic, jamais de la publication) : c'est
     lui qui ferme les fenêtres et qui borne l'état retenu pour la déduplication `event_id` ;
   - `outputMode("append")` : une session n'est écrite qu'une fois **fermée**, donc le verdict
     « abandonné » est définitif et n'est jamais corrigé à l'écran après coup ;
   - **MERGE sur `session_id`** dans `staging/shop-sessions/`, puis relevé **recalculé** depuis cette
     table : même stratégie qu'ADR-013, donc rejouer tout le topic ne change aucun chiffre ;
   - **pic de fraude** : fenêtre glissante de 15 min (pas de 5 min) sur `raw/order-events/`, par
     client, seuil à 3 refus. Les refus ne portent pas le client (contrat `payment_refused`) : il est
     retrouvé en joignant `order_created` sur `order_id` — ce que la clé de partition par commande
     rend possible.

**Ce que le relevé dit explicitement.** `funnel.closedSessions` ne compte que les sessions closes, et
`openSessions` n'est pas additionné aux abandons : un visiteur qui vient d'ajouter au panier est en
train d'acheter, pas en train d'abandonner. Le taux d'abandon est rapporté aux sessions **avec
panier**, jamais à toutes les sessions — sinon un visiteur qui n'a rien mis au panier gonflerait le
taux.

**Le pic de fraude est provoqué pour de vrai.** `python market.py fraude [n]` passe `n` commandes
au-dessus de 200 € pour le même client **par la gateway** : la saga s'exécute, le stock est réservé
puis rendu, `payment-service` refuse, et chaque refus publie un `payment_refused`. Rien n'est injecté
directement dans Kafka — un faux `order_created` aurait d'ailleurs fait **échouer** le rapprochement
avec PostgreSQL d'ADR-013, ce qui est la preuve que ce rapprochement sert.

**Suivi du flux.** Les trois jobs d'ingestion publient
`consumption/overview/stream-health/<flux>.json` (messages publiés, ingérés, retard, débit sur la
dernière minute d'activité du topic, messages hors contrat), servi par `GET /v1/dashboard/stream`.
Un fichier **par flux** et non un fichier commun : trois jobs écrivent, et deux écritures
concurrentes sur le même objet en écraseraient une. Le retard ne pouvait pas venir de
`kafka-exporter` : les jobs Spark gardent leurs offsets dans leur **checkpoint**, pas dans un groupe
de consommateurs (déjà constaté en ADR-012).

## Conséquences

**Positives**

- Les trois cas d'usage du sujet sont livrés (rupture proche, entrepôt saturé, panier abandonné, pic
  de fraude), et les deux derniers reposent sur des notions que les autres jobs n'utilisaient pas :
  fenêtre de session et fenêtre glissante.
- Le nombre d'abandons est **prédit avant d'être calculé**, donc vérifiable sans faire confiance au
  job.
- Le rejeu complet du topic ne change aucun chiffre (sessions écrites par MERGE, relevés recalculés).
- Les clics ne portent aucune donnée personnelle : `session_id` est un code aléatoire, et le contrat
  interdit adresse IP, agent utilisateur et email.

**Négatives, assumées**

- Un abandon est connu avec jusqu'à 30 minutes de retard (20 min d'inactivité + 10 min de watermark).
  C'est le prix de la justesse ; des valeurs plus courtes couperaient de vraies visites en deux.
- Les sessions les plus récentes ne sont jamais jugées. Le relevé le dit au lieu de les compter.
- Le producteur fabrique du trafic **passé** : une fenêtre de session ne se referme que lorsque le
  watermark a dépassé sa fin, donc des clics émis à l'instant même ne produiraient aucun relevé — ce
  qui serait correct, mais indémontrable en séance.
- Le seuil de fraude (3 refus en 15 min) est un choix, pas une science. Il est écrit en tête du job,
  en constante nommée, pour pouvoir être discuté devant le jury.

**Plan B.** Si la fenêtre de session posait problème (état trop gros sur un trafic réel), la règle
retomberait sur une fenêtre fixe de 30 minutes avec une marge : moins juste, mais même relevé et même
contrat d'API.
