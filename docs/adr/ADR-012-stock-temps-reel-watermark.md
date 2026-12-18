# ADR-012 — Stock courant en temps réel : socle batch + flux, watermark sur `occurred_at`, déduplication sur `event_id`

- **Statut :** acceptée
- **Date :** 2026-12-08
- **Volet :** 4 (temps réel), avec un pied dans le volet 2 (Lakehouse)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-006](ADR-006-kafka-outbox-evenements.md) (outbox, livraison « au moins une fois »),
  ADR-004 (Data Lake, à venir : les quatre zones utilisées ici)

## Contexte

L'onglet **Logistique** doit afficher le taux de remplissage de chaque entrepôt (stock ÷ capacité,
alerte au-delà du seuil de l'entrepôt), et le jury vérifie que le chiffre vient d'un **vrai flux**, pas
d'une requête SQL faite au moment de l'affichage.

`stock-service` publie désormais un événement `stock_changed` par mouvement sur `market.stock.events`
(ADR-006). Trois propriétés de ce flux commandent la conception :

1. **La livraison est « au moins une fois ».** Si le `COMMIT` du relais échoue après une publication
   réussie, le même `event_id` repart. Un consommateur qui compte sans déduplication se trompe.
2. **Un message porte l'état APRÈS mouvement d'un seul couple (produit, entrepôt)** — `quantity`,
   `reserved`, `available` — et non le stock de l'entrepôt entier. Le flux ne connaît donc que les
   produits qui ont bougé **depuis sa mise en route** : 300 produits existent, 3 ont bougé ce soir.
3. **Le temps qui compte est `occurred_at`** (heure d'écriture en base), pas l'heure de publication ni
   celle de traitement : un relais en retard ou un redémarrage de broker ne doit pas décaler un chiffre.

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| **Socle batch + flux, watermark sur `occurred_at`, dédup `event_id`** (retenue) | Chiffre complet dès le premier affichage (les 300 produits), et frais pour ceux qui bougent. Le watermark borne l'état gardé en mémoire ; la déduplication absorbe le rejeu de l'outbox | Deux sources à raccorder, et une règle de préséance à écrire (le flux gagne sur la photo) |
| Flux seul, état reconstruit depuis le début du topic | Une seule source, pas de dépendance au batch | Faux : la rétention du topic est de 7 jours, et un produit qui n'a jamais bougé n'y apparaît pas. Le taux de remplissage serait sous-évalué, donc l'alerte « entrepôt saturé » muette |
| Somme des `quantity_delta` depuis un état initial | Pas besoin de l'état absolu dans le message | Un seul doublon ou un seul message manquant fausse le total **définitivement**. Avec l'état absolu, un doublon est sans effet et un trou se répare au mouvement suivant |
| Requête SQL du dashboard sur `inventory.v_warehouse_fill` | Exact, immédiat, trivial | Ce n'est pas du temps réel, et cela donnerait au BFF un accès direct à la base d'un service — interdit par l'architecture (le rôle `svc_dashboard` n'a aucun schéma) |
| `dropDuplicates(["event_id"])` sans watermark | Déduplication exacte sur tout l'historique | L'état grandit sans fin : le job finit par tomber. C'est précisément ce que le volet 4 demande de borner |

## Décision

Deux jobs Spark Structured Streaming, un par zone traversée
([`data/streaming/spark-jobs/`](../../data/streaming/spark-jobs/README.md)) :

```
market.stock.events ──► raw/stock-events/ (Delta, tel que livré, doublons compris)
                   stock_kafka_to_raw.py
                             │  withWatermark("occurred_at", "10 minutes")
                             │  dropDuplicatesWithinWatermark(["event_id"])
                             ▼
                   staging/stock-live/ (Delta, MERGE gardé par occurred_at puis offset)
                             │  + socle batch curated/postgres/stock/
                             ▼
                   consumption/inventory-current/ (Parquet) ──► GET /v1/dashboard/logistics
```

- **Watermark : 10 minutes sur `occurred_at`.** Très au-dessus du relais (1 s) et d'un redémarrage de
  broker, assez bas pour que l'état reste petit. Un mouvement livré avec plus de 10 minutes de retard
  est **ignoré** plutôt que de corriger un chiffre déjà publié : un stock se corrige au mouvement
  suivant, alors qu'un historique réécrit après coup est indéfendable devant un jury.
- **Déduplication sur `event_id`**, la clé que l'enveloppe porte pour cela
  ([`contracts/events/envelope.json`](../../contracts/events/envelope.json)) — et non sur
  `(warehouse_id, product_id)`, qui bouge légitimement plusieurs fois.
- **Le `MERGE` dans `staging/stock-live/` est idempotent** : il n'écrase une ligne que si le mouvement
  entrant est plus récent (`occurred_at`, puis offset Kafka pour départager deux mouvements d'une même
  transaction). Même un doublon arrivé hors fenêtre de watermark est donc sans effet.
- **Le flux prend le pas sur la photo batch**, couple par couple : `coalesce(flux, batch)`. La photo
  vient de `python market.py lake-run` (export PostgreSQL → `raw` → `curated`, ingestion **batch** du
  volet 2) ; le flux fournit l'ingestion **streaming** du même volet. C'est la définition du lakehouse.
- **Checkpoint** dans `staging/_checkpoints/` pour les deux jobs : arrêtés en pleine démonstration, ils
  reprennent à l'offset exact, sans perte ni double comptage.

### Le cas d'usage d'alerte du volet 4

Le même job publie `consumption/overview/stock-alerts.json`, servi par
`GET /v1/dashboard/alerts` et affiché dans l'onglet Vue d'ensemble :

| Type | Règle | Gravité |
|---|---|---|
| `OUT_OF_STOCK` | `SUM(available) <= 0` pour le produit, tous entrepôts confondus | critique |
| `NEAR_STOCKOUT` | `0 < SUM(available) <= SUM(safety_stock)` | alerte |
| `WAREHOUSE_SATURATED` | `fill_rate_pct > alert_threshold_pct` de l'entrepôt | alerte |

Deux choix à défendre :

- **Maille produit** pour les deux premiers types : l'écran répond à « ce produit risque-t-il de
  manquer ? ». `GET /v1/inventory/low-stock` de l'API Stock répond par **ligne de stock** (un produit
  dans un entrepôt) ; ses chiffres sont donc plus élevés, et ce n'est pas une incohérence.
- **Liste bornée à 50 alertes, totaux exacts** (`counts`, plus `truncated`) : un écran n'affiche pas
  300 lignes, mais le jury doit pouvoir lire le compte réel.
- `safety_stock` ne figure pas dans l'événement (il ne bouge pas à chaque mouvement) : il vient de la
  photo batch, comme le reste du socle.

Côté CAP/BASE, cet affichage est **AP** et assumé comme tel : le chiffre publié est *éventuellement*
cohérent avec PostgreSQL (il l'est à la seconde près en pratique). La cohérence forte reste là où elle
doit être, dans la transaction du Stock (ADR-001) : on ne vend jamais une unité qu'on n'a pas, même si
le dashboard a une seconde de retard.

## Conséquences

**Ce que cela apporte**

- L'onglet Logistique affiche les six entrepôts avec leur seuil propre, alimenté par le flux.
- Les deux exigences nommées du volet 4 — watermark et déduplication — sont démontrables en une
  commande, sur des événements réellement produits par un service.
- Le même chiffre peut être rapproché de la vue SQL `inventory.v_warehouse_fill` : batch, flux et base
  doivent coïncider, ce qui est un contrôle de bout en bout.

**Ce que cela coûte**

- Le socle batch est un **prérequis** : sans `curated/postgres/stock/`, le job s'arrête avec un message
  explicite plutôt que de publier un chiffre faux.
- Deux jobs et un état Delta de plus à surveiller.
- Un mouvement très en retard (> 10 minutes) est perdu pour l'affichage — jamais pour la base.

**Plan B**

Si le flux est en panne pendant la soutenance, `python market.py lake-run` republie le taux de
remplissage depuis PostgreSQL : l'onglet reste juste, seule la fraîcheur se perd. La sortie de
`python market.py stream-stock` est par ailleurs conservée dans
[`docs/evidence/`](../evidence/stock_stream_current.txt).
