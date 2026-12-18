# Générateur d'événements — trafic de la boutique

Simule des **parcours de visiteurs** sur le topic `market.shop.clicks` : c'est ce qui donne de la
matière au cas d'usage « panier abandonné » ([ADR-014](../../../docs/adr/ADR-014-cas-usage-temps-reel-boutique.md)).

- **Technologie :** Python 3.12 + `confluent-kafka`
- **Étape du projet :** 5 (voir le README principal, section « Où en est le projet »)
- **Contrat des messages :** [`contracts/events/click.json`](../../../contracts/events/click.json)

## Pourquoi ce conteneur existe

Le BFF de [`ui/shop/`](../../../ui/shop) publie les clics d'un **vrai** visiteur. C'est la bonne
source, mais elle ne suffit pas à démontrer un cas d'usage : un taux d'abandon n'a de sens que sur des
centaines de sessions. Ce conteneur les fabrique.

Il ne simule pas des clics indépendants mais un **parcours** :

```
page_view(home) -> page_view(catalog) [-> search] -> product_view x N
                [-> add_to_cart x M [-> checkout_start]]
```

Une session qui ajoute au panier **sans** `checkout_start` est un panier abandonné.

## Il annonce ce que le flux doit retrouver

Règle que ce producteur s'impose : il applique **lui-même** la règle de fermeture de Spark (fenêtre de
session de 20 min + watermark de 10 min) et annonce le nombre d'abandons qu'il vient de créer. Le job
`shop_stream_usecases.py` doit retrouver exactement ce chiffre. Un simulateur qui ne prédit rien ne
prouve rien.

```
Topic market.shop.clicks — 2287 message(s) pour 400 session(s)
Paniers abandonnés simulés : 64
  dont sessions closes, que le flux doit confirmer : 60
  sessions encore ouvertes au watermark (non jugées) : 49
```

Les horodatages sont **passés** : une fenêtre de session ne se referme que lorsque le watermark a
dépassé sa fin, donc des clics émis à l'instant même ne produiraient aucun relevé — correct, mais
indémontrable en séance.

## Lancer

```bash
python market.py clics                          # 400 sessions, aussi vite que possible
python market.py clics --sessions 2000           # plus de trafic
python market.py clics --debit 50                # 50 messages/s : simuler un pic tenu
```

Puis la détection : `python market.py stream-clics`.

## Réglages

Tous par variables d'environnement (voir le bloc `event-producer` de `docker-compose.yml`) :
`PRODUCER_SESSIONS`, `PRODUCER_RATE`, `PRODUCER_ABANDON_RATE`, `PRODUCER_CART_RATE`,
`PRODUCER_SPAN_MIN`, `PRODUCER_DELAY_MIN`, `PRODUCER_PRODUCTS`, `PRODUCER_SEED`.

Graine fixe `42` par défaut, comme [`data/generator/`](../../generator) : le même trafic partout, donc
le même nombre d'abandons à retrouver.

## Aucune donnée personnelle

`session_id` est un code aléatoire de 32 caractères, sans lien avec un compte. Le contrat interdit le
reste : pas d'adresse IP, pas d'agent utilisateur, pas d'email.

## Pas de commandes ici

Le simulateur ne publie **que** des clics. Fabriquer de faux `order_created` dans Kafka ferait échouer
le rapprochement avec PostgreSQL du flux des commandes
([ADR-013](../../../docs/adr/ADR-013-releve-horaire-des-commandes.md)) — et ce serait la preuve que ce
rapprochement sert. Pour de vraies commandes : `python market.py fraude [n]`, qui passe par la
gateway et provoque de vrais refus de paiement.
