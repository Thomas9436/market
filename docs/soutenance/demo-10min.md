# Démo de 10 minutes — script minute par minute

Fil conducteur : **« on suit une commande, du clic du client jusqu'au tableau de bord, et on casse des
choses en direct pour montrer que la plateforme tient »**. Une seule histoire, pas une visite des 14 démos
de [demo.md](demo.md) : le reste sert pour les questions.

Deux rôles : **A pilote l'écran** (souris + terminal), **B raconte**. On échange à mi-parcours (min 5).

## Avant d'entrer (compter 45 min ; `demo` seul à T − 15 min)

```bash
python market.py reset         # repartir d'une base propre : trafic et réassorts des répétitions modifient le stock
python market.py lake-run      # publie aussi l'historique des 30 jours (sales_history.py)
python market.py time-travel   # 5 à 20 min : on n'en montre que la sortie à 8:45
python market.py demo          # 15 vérifications : tout doit être vert (sinon : demo --reparer)
```

Le temps de faire tourner `lake-run`, **libérer la machine** : rien d'autre de lourd ne doit tourner
(autre projet Docker, tests, IDE gourmand). La répétition automatique l'a montré : machine saturée,
le flux met plus de 5 min à rattraper une coupure et un service peut tomber.

Pour **répéter sans personne** : `python market.py demo --repetition` joue tout le script (écrans
dans Chrome, terminaux au même moment) et chronomètre chaque étape → `docs/evidence/repetition_demo.txt`.
Puis `reset` et `lake-run` avant la vraie démo.

**Tout se joue dans la boutique**, plus un terminal à trois onglets. Grafana n'est ouvert qu'en cas de
question : l'onglet Observabilité trace les mêmes courbes, lues dans Prometheus par le BFF, et a un
bouton « Ouvrir dans Grafana ».

1. Boutique <http://localhost:3000> — **déconnectée**
2. Boutique, 2ᵉ fenêtre privée — connectée **admin**, onglet Vue d'ensemble
3. Boutique, 3ᵉ fenêtre (même session **admin** que la 2ᵉ) sur la Vue d'ensemble : elle ne sert qu'à
   suivre la commande de la coupure, de 5:00 à 9:45
4. Terminal, trois onglets à la racine du dépôt, police agrandie (Ctrl +) : **T1** (`trafic`),
   **T2** (`circuit`, sortie de `time-travel`), **T3** (`live --coupure`, occupé plusieurs minutes)
5. `docs/evidence/` ouvert dans l'explorateur : **plan B** si une démo rate

## Le déroulé

| Min | Écran | Ce qu'on fait | Ce qu'on dit (B) | Volet |
|---|---|---|---|---|
| **0:00 – 1:00** | Diapo schéma d'architecture | Rien à cliquer | Le pitch : 5 services derrière Traefik, PostgreSQL + MongoDB, Kafka + Spark, Lakehouse Delta, observabilité. « Tout ce que vous allez voir vient des vraies bases. Une seule commande : `python market.py up`. » | — |
| **1:00 – 2:30** | Fenêtre 1 (déconnectée) | Parcourir le catalogue, ouvrir une fiche, ajouter **2 produits**, passer en caisse → **demande de connexion** ; se connecter, valider ; montrer le suivi en 5 étapes | « Le catalogue est dans MongoDB, servi en GraphQL : un téléviseur et un t-shirt n'ont pas les mêmes champs. Aucun prix ne part du navigateur. La **saga** : prix au Catalogue → réservation au Stock → paiement → commande écrite dans la même transaction qu'un événement **outbox**. Double clic = une seule commande (idempotence). » | 1, 3 |
| **2:30 – 3:15** | Fenêtre 1 : une commande **> 200 €** | Refus du paiement | « Refus au-dessus de 200 €. La saga **compense** : le stock réservé est rendu. » | 3 |
| **3:15 – 3:30** | T1 | `python market.py trafic --rythme 1` — **on le laisse tourner** | « Pour que l'écran vive, des commandes arrivent maintenant toutes les secondes, par la gateway, avec la vraie saga — 15 % au-dessus de 200 €, donc refusées. » | 3 |
| **3:30 – 5:00** | Fenêtre 2 (admin) → **Vue d'ensemble** | Les chiffres du jour et les commandes par heure **montent seuls** ; descendre sur « Ventes des 30 derniers jours » : survoler la courbe, les 10 meilleurs produits, entrepôts, canaux | « Deux chemins, une seule définition. Le jour en cours vient du **flux** : Kafka → Spark Structured Streaming, watermark 10 min, dédup sur `event_id`, rapproché de PostgreSQL — un écart arrête le job. L'historique vient du **batch PySpark** sur le Lakehouse : les 120 000 commandes du jeu de données n'ont jamais traversé Kafka. Même définition : une vente = une commande payée. » | 2, 4 |
| **5:00 – 5:45** | T3, puis fenêtre 3 | **On échange : B pilote, A raconte.** `python market.py live --coupure` ; dès que la référence `ORD-…` s'affiche, fenêtre 3 → onglet **Commandes** → **cliquer dessus** (moins de 20 s : `trafic` la pousse hors de la première page ; sinon « Suivantes »). Étapes 2 à 4 **« en attente »**. **Laisser T3 et la fenêtre 3 ouvertes, ne pas attendre** | « On vient de tuer le job Spark brutalement, et un client a commandé pendant la coupure. Sa commande est payée, son événement attend dans Kafka, mais Spark ne l'a pas vue. Le job redémarre sur son **checkpoint**. On continue, et on reviendra la voir à la fin. » | 4 |
| **5:45 – 6:45** | Vue d'ensemble → alerte « Rupture proche » → **Ajuster →** → Logistique | Bouton **+50** sur un entrepôt : message « Mouvement publié sur Kafka » | « Une vraie écriture : `PUT /v1/inventory` avec **verrou optimiste** (`If-Match` : si une commande a bougé la ligne entre-temps, 412). Le mouvement part par l'outbox du Stock, le flux logistique le relit : l'alerte disparaît et le remplissage bouge au prochain relevé. » | 1, 4 |
| **6:45 – 8:00** | Fenêtre 2 → **Observabilité** (fenêtre 15 min), puis T2 : `python market.py circuit` | Montrer le débit de `trafic` sur les courbes ; pendant `circuit`, le badge passe **« circuit payment-service : OUVERT »**, les 5xx de la gateway apparaissent ; au redémarrage, il se referme | « Courbes tirées de Prometheus : les services et **Traefik lui-même**. On arrête le paiement : après les échecs le **circuit s'ouvre**, les commandes sont refusées en 250 ms au lieu d'attendre 5 s. Pas d'iframe Grafana : la page n'appelle que la gateway. Grafana et les traces Tempo sont à un clic. » | 3 |
| **8:00 – 8:45** | Fenêtre 1 : se connecter **analyst** ; Logistique → **+50** ; puis taper `/dashboard/observabilite` | **403 du Stock** affiché sous le formulaire ; 403 sur l'onglet forcé | « Le bouton n'est pas grisé : c'est **le service** qui refuse, d'après le contrat OpenAPI. 401 à la gateway sans jeton, 403 dans le service. La matrice des droits est générée depuis les contrats et vérifiée en CI. » | 3 |
| **8:45 – 9:20** | T2 : sortie de `python market.py time-travel` (lancé avant) | Lecture `versionAsOf` | « La nuit, le batch déverse PostgreSQL dans le Lakehouse : raw, staging (courriels déjà pseudonymisés), curated, consumption. Delta garde l'historique : on relit la table telle qu'elle était avant le dernier passage. » | 2 |
| **9:20 – 9:45** | Fenêtre 3 (laissée ouverte) | Sans recharger : les 4 étapes sont vertes, **« comptée »** deux fois, **doublons gardés en raw : 0** | « Revoilà la commande passée pendant la panne. Elle est comptée, une seule fois : rien de perdu, rien en double. Le job a repris exactement où il s'était arrêté. Notre exactly-once : au moins une fois + dédup sur `event_id` + MERGE idempotent. » | 4 |
| **9:45 – 10:00** | Diapo de fin | Ctrl+C sur T1 : `trafic` imprime son bilan | « 4 volets, chaque exigence a une preuve rejouable (`docs/evidence/`), tests à chaque commit. Nos écarts sont assumés et écrits dans des ADR. Questions ? » | — |

## Règles d'or

- **Une phrase par écran.** Le jury lit l'écran ; on dit *pourquoi*, pas *quoi*.
- **Ne jamais attendre en silence.** Pendant `circuit` (≈ 50 s), celui qui raconte explique la théorie.
- **Ne pas attendre la coupure.** Mesurée à environ 3 min sous `trafic` après un `reset`, pour 4 min 20
  disponibles ; elle a déjà pris 7 min sur une machine chargée et une base remplie par les répétitions.
  D'où `reset` et machine libérée avant d'entrer.
- **Si la commande est encore « en attente » à 9:20** : le dire (« Spark rattrape son retard »), montrer
  `docs/evidence/checkpoint_coupure.txt`, et rouvrir la fenêtre 3 pendant les questions.
- **Pendant la coupure, ne pas revenir sur la Vue d'ensemble pour les commandes** : ses chiffres du jour
  sont figés jusqu'au rattrapage. Les alertes de stock viennent d'un autre flux et restent à jour.
- **`trafic` modifie la base** (vraies commandes) comme les réassorts : `reset` puis `lake-run` avant chaque répétition.
- **Lancer `time-travel` avant la soutenance** (5 à 20 min) et ne montrer que la sortie : il prend trop de temps en direct.
- **Mots de passe** : tapés par vous, jamais affichés ; connectez la fenêtre admin avant d'entrer.
- **Si ça rate** : ne pas déboguer en direct. « Voici la même démo enregistrée » → fichier de `docs/evidence/`.

## Gardé pour les questions (déjà prêt, ne pas montrer d'office)

`explain` (index avant/après), `restore-test`, `bulkhead`, `debit` (429), `charge` (p95/p99), `clics` +
`fraude` (panier abandonné, pic de fraude), `catalog` (catalogue de données), `rbac-demo`.
Dans l'application : onglet Logistique → **Le Lakehouse derrière cet onglet** (zones, catalogue,
versions Delta) ; onglet Commandes → **cliquer sur une référence** pour suivre la commande de la
saga jusqu'aux registres du flux, avec sa trace Tempo (« et cette commande, elle est où dans le lac ? »). Voir
[demo.md](demo.md) pour l'attendu et le plan B de chacun.
