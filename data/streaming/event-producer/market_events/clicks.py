"""Simulateur de trafic de la boutique : parcours de visiteurs vers Kafka (volet 4).

Le topic `market.shop.clicks` est déclaré depuis l'étape 5 mais personne n'y
écrivait : le BFF de `ui/shop/` publie les clics d'un **vrai** visiteur, ce qui
ne suffit pas pour montrer un cas d'usage (il faudrait des centaines de
sessions). Ce conteneur fabrique ce trafic, à débit réglable.

Ce qu'il simule, c'est un **parcours**, pas des clics indépendants :

    page_view(home) -> page_view(catalog) [-> search] -> product_view x N
                    [-> add_to_cart x M [-> checkout_start]]

Une session qui ajoute au panier **sans** `checkout_start` est un **panier
abandonné** : c'est le cas d'usage que `shop_stream_usecases.py` recalcule, par
fenêtre de session, de son côté. D'où la règle de ce fichier : il **annonce** le
nombre d'abandons qu'il vient de créer, et le job Spark doit retrouver le même.
Un simulateur qui ne prédit rien ne prouve rien.

Aucune donnée personnelle : l'identifiant de session est un code aléatoire, et
le contrat (`contracts/events/click.json`) interdit tout le reste — pas
d'adresse IP, pas d'agent utilisateur, pas d'email.

Les horodatages sont **passés** (voir `SPAN_MIN` et `DELAY_MIN`), pour une
raison de fond : une fenêtre de session ne se referme que lorsque le watermark
a dépassé sa fin plus le délai d'inactivité. Avec des événements à l'instant
même, aucune session ne serait close et le relevé serait vide — ce qui est
correct, mais indémontrable en séance. Les sessions les plus récentes restent
d'ailleurs ouvertes, et le compte annoncé ici les écarte comme le fait Spark.

Réglages (variables d'environnement) :

| Variable | Défaut | Rôle |
|---|---|---|
| `KAFKA_BOOTSTRAP` | `kafka:9092` | broker |
| `CLICKS_TOPIC` | `market.shop.clicks` | topic (voir `data/kafka/topics.conf`) |
| `PRODUCER_SESSIONS` | `400` | nombre de sessions simulées |
| `PRODUCER_RATE` | `0` | messages par seconde (`0` = aussi vite que possible) |
| `PRODUCER_ABANDON_RATE` | `0.45` | part des paniers laissés sans passage en caisse |
| `PRODUCER_CART_RATE` | `0.40` | part des sessions qui ajoutent au panier |
| `PRODUCER_SPAN_MIN` | `240` | durée passée sur laquelle les sessions sont étalées |
| `PRODUCER_DELAY_MIN` | `5` | recul du dernier événement par rapport à maintenant |
| `PRODUCER_PRODUCTS` | `300` | nombre de produits du catalogue (`product_id` de 1 à N) |
| `PRODUCER_SEED` | `42` | graine : même trafic à chaque fois (comme `data/generator/`) |
"""
import datetime as dt
import json
import os
import random
import time
import uuid

from confluent_kafka import Producer

# Doivent rester en accord avec shop_stream_usecases.py : c'est la même règle,
# écrite des deux côtés, qui rend la prédiction ci-dessous vérifiable.
GAP_MIN = 20
WATERMARK_MIN = 10

PAGES_PAR_ACTION = {
    "page_view": "home",
    "search": "catalog",
    "product_view": "product",
    "add_to_cart": "product",
    "remove_from_cart": "cart",
    "checkout_start": "checkout",
}

TERMES = [
    "casque bluetooth", "chaise bureau", "cafetière", "tapis de course",
    "lampe led", "sac à dos", "clavier mécanique", "montre connectée",
]


def entier(nom: str, defaut: int) -> int:
    return int(os.environ.get(nom, defaut))


def reel(nom: str, defaut: float) -> float:
    return float(os.environ.get(nom, defaut))


BOOTSTRAP = os.environ.get("KAFKA_BOOTSTRAP", "kafka:9092")
TOPIC = os.environ.get("CLICKS_TOPIC", "market.shop.clicks")
SESSIONS = entier("PRODUCER_SESSIONS", 400)
RATE = reel("PRODUCER_RATE", 0)
ABANDON_RATE = reel("PRODUCER_ABANDON_RATE", 0.45)
CART_RATE = reel("PRODUCER_CART_RATE", 0.40)
SPAN_MIN = entier("PRODUCER_SPAN_MIN", 240)
DELAY_MIN = entier("PRODUCER_DELAY_MIN", 5)
PRODUITS = entier("PRODUCER_PRODUCTS", 300)
SEED = entier("PRODUCER_SEED", 42)


def evenement(session_id: str, action: str, moment: dt.datetime, **extra) -> dict:
    """Un message conforme à contracts/events/click.json.

    `aggregate_id` répète `session_id` : c'est la clé de partition Kafka, donc
    le parcours d'un visiteur reste ordonné dans une seule partition. Sans cela,
    `add_to_cart` et `checkout_start` pourraient être lus dans l'autre sens et
    une session réellement passée en caisse serait comptée comme abandonnée.
    """
    charge = {
        "session_id": session_id,
        "action": action,
        "page_type": PAGES_PAR_ACTION[action],
        "product_id": extra.get("product_id"),
        "quantity": extra.get("quantity"),
        "search_terms": extra.get("search_terms"),
    }
    return {
        "event_id": str(uuid.uuid4()),
        "event_type": "click",
        "event_version": 1,
        # Heure métier du clic : c'est le temps d'événement des fenêtres de
        # session côté Spark (jamais l'heure de publication).
        "occurred_at": moment.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "producer": "event-producer",
        "aggregate_type": "session",
        "aggregate_id": session_id,
        "payload": charge,
    }


def parcours(alea: random.Random, debut: dt.datetime) -> tuple[list[dict], bool]:
    """Fabrique une session complète. Renvoie ses messages et « panier abandonné ? »."""
    session_id = uuid.UUID(int=alea.getrandbits(128)).hex
    moment = debut
    messages: list[dict] = []

    def pas(action: str, **extra) -> None:
        nonlocal moment
        # Entre deux clics : de 2 à 70 s. Toujours bien au-dessous du délai
        # d'inactivité, sinon une seule visite se couperait en deux sessions.
        moment = moment + dt.timedelta(seconds=alea.uniform(2, 70))
        messages.append(evenement(session_id, action, moment, **extra))

    pas("page_view")
    pas("page_view")
    if alea.random() < 0.35:
        pas("search", search_terms=alea.choice(TERMES))

    vus = [alea.randint(1, PRODUITS) for _ in range(alea.randint(1, 4))]
    for produit in vus:
        pas("product_view", product_id=produit)

    panier = alea.random() < CART_RATE
    if not panier:
        return messages, False

    for produit in alea.sample(vus, k=alea.randint(1, len(vus))):
        pas("add_to_cart", product_id=produit, quantity=alea.randint(1, 3))
    if alea.random() < 0.15:
        pas("remove_from_cart", product_id=vus[0], quantity=1)

    abandonne = alea.random() < ABANDON_RATE
    if not abandonne:
        pas("checkout_start")
    return messages, abandonne


def principal() -> None:
    alea = random.Random(SEED)
    maintenant = dt.datetime.now(dt.timezone.utc)
    fin_trafic = maintenant - dt.timedelta(minutes=DELAY_MIN)
    debut_trafic = fin_trafic - dt.timedelta(minutes=SPAN_MIN)

    sessions: list[tuple[list[dict], bool]] = []
    for _ in range(SESSIONS):
        depart = debut_trafic + dt.timedelta(
            seconds=alea.uniform(0, max(1, SPAN_MIN * 60 - 600))
        )
        sessions.append(parcours(alea, depart))

    messages = [msg for session, _ in sessions for msg in session]
    # Publication dans l'ordre du temps : c'est ce que ferait un vrai trafic, et
    # cela évite de livrer la fin d'une session avant son début.
    messages.sort(key=lambda msg: msg["occurred_at"])

    # La même règle que Spark, écrite ici : une fenêtre de session se referme
    # quand le watermark (plus grand temps d'événement vu, moins le retard
    # accepté) dépasse sa fin plus le délai d'inactivité.
    dernier = max(
        dt.datetime.fromisoformat(msg["occurred_at"].replace("Z", "+00:00"))
        for msg in messages
    )
    watermark = dernier - dt.timedelta(minutes=WATERMARK_MIN)
    limite = watermark - dt.timedelta(minutes=GAP_MIN)

    abandons = 0
    abandons_closes = 0
    ouvertes = 0
    for session, abandonne in sessions:
        fin = dt.datetime.fromisoformat(session[-1]["occurred_at"].replace("Z", "+00:00"))
        close = fin <= limite
        ouvertes += 0 if close else 1
        if abandonne:
            abandons += 1
            abandons_closes += 1 if close else 0

    producteur = Producer({
        "bootstrap.servers": BOOTSTRAP,
        "client.id": "market-event-producer",
        # Toutes les répliques doivent accuser réception, et le broker refuse un
        # doublon de republication : le simulateur ne fabrique pas lui-même les
        # doublons que le pipeline est censé savoir écarter.
        "acks": "all",
        "enable.idempotence": True,
        "linger.ms": 20,
    })

    echecs = 0

    def livre(erreur, _message) -> None:
        nonlocal echecs
        if erreur is not None:
            echecs += 1
            print(f"Échec de publication : {erreur}", flush=True)

    attente = 1.0 / RATE if RATE > 0 else 0.0
    for index, message in enumerate(messages, start=1):
        producteur.produce(
            TOPIC,
            key=message["aggregate_id"].encode("utf-8"),
            value=json.dumps(message, ensure_ascii=False).encode("utf-8"),
            on_delivery=livre,
        )
        producteur.poll(0)
        if attente:
            time.sleep(attente)
        if index % 500 == 0:
            print(f"{index}/{len(messages)} message(s) publié(s)…", flush=True)

    restants = producteur.flush(30)

    print(f"\nTopic {TOPIC} — {len(messages)} message(s) pour {SESSIONS} session(s)", flush=True)
    print(f"Trafic simulé du {debut_trafic:%Y-%m-%d %H:%M} au {fin_trafic:%H:%M} UTC "
          f"(graine {SEED}, débit {RATE or 'maximum'})", flush=True)
    print(f"Paniers abandonnés simulés : {abandons}", flush=True)
    print(f"  dont sessions closes, que le flux doit confirmer : {abandons_closes}", flush=True)
    print(f"  sessions encore ouvertes au watermark (non jugées) : {ouvertes}", flush=True)
    print(f"Règle de fermeture : dernier clic <= {limite:%H:%M:%S} UTC "
          f"(watermark {WATERMARK_MIN} min + inactivité {GAP_MIN} min)", flush=True)
    if restants or echecs:
        raise SystemExit(f"Publication incomplète : {restants} en attente, {echecs} en échec.")


if __name__ == "__main__":
    principal()
