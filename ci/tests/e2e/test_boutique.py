"""Parcours complet d'un visiteur anonyme sur la boutique (ADR-009, ADR-011).

Tout passe par le **front** (`http://localhost:3000`), jamais par la gateway :
c'est précisément ce qu'on veut démontrer — le navigateur ne connaît que
`/api/*`, et seul le serveur Next parle à la plateforme, avec le compte
technique `svc-shop`.

Le parcours joué : catalogue → fiche produit → disponibilité → **connexion** →
commande → suivi. Puis les trois pièges que le projet a dû traiter :

- **l'identité** : commander exige une session, et le navigateur n'envoie
  aucune identité — le BFF lit le courriel dans le cookie `httpOnly` et l'API
  Commandes retrouve (ou crée) la fiche client (ADR-015) ;
- **l'idempotence** : rejouer le même passage en caisse avec la même clé ne
  crée pas une deuxième commande ;
- **le cloisonnement** : le compte technique peut lire *toutes* les commandes,
  donc la boutique s'interdit de le faire — une référence qui n'a pas été
  passée depuis ce navigateur répond 403.
"""
from __future__ import annotations

import uuid

import pytest

from client import Client


@pytest.fixture
def acheteur(navigateurs: dict[str, Client]) -> Client:
    """Un navigateur déjà connecté, qui sert d'acheteur.

    On réutilise la session ouverte une seule fois par la fixture
    `navigateurs` : `/v1/auth/login` est limité à 10 appels par minute, et un
    client ne se reconnecte pas entre deux clics.
    """
    return navigateurs["logistics"]


@pytest.fixture(scope="module")
def catalogue(url_boutique: str) -> list[dict]:
    reponse = Client(url_boutique).get("/api/products?limit=20")
    assert reponse.status == 200, f"HTTP {reponse.status} sur /api/products : {reponse.texte[:200]}"
    items = reponse.json()["items"]
    assert items, "Catalogue vide : `python market.py seed` a-t-il tourné ?"
    return items


def produit_abordable(catalogue: list[dict]) -> dict:
    """Un produit assez bon marché pour que le paiement soit accepté (< 200 €).

    Le paiement refuse au-dessus de 20 000 centimes : commander le plus cher du
    catalogue ferait échouer ce test pour une bonne raison, qui est testée
    ailleurs (`test_saga.py`).
    """
    actifs = [p for p in catalogue if p.get("status") == "active" and p["priceCents"] < 15_000]
    assert actifs, "Aucun produit actif sous 150 € dans le catalogue"
    return min(actifs, key=lambda p: p["priceCents"])


def test_la_vitrine_repond_sans_jeton(boutique: Client) -> None:
    """Un visiteur anonyme voit le catalogue : il n'existe aucun compte client."""
    page = boutique.get("/")
    assert page.status == 200
    assert "market" in page.texte.lower()


def test_le_catalogue_vient_du_service_catalogue(catalogue: list[dict]) -> None:
    """Les champs sont ceux du contrat GraphQL, pas des libellés inventés."""
    produit = catalogue[0]
    for champ in ("productId", "name", "priceCents", "status", "category"):
        assert champ in produit, f"Champ {champ} absent : {sorted(produit)}"
    # Prix en centimes, entiers : la règle du projet, vérifiable à l'œil nu.
    assert isinstance(produit["priceCents"], int)


def test_une_fiche_produit_et_sa_disponibilite(boutique: Client, catalogue: list[dict]) -> None:
    produit = produit_abordable(catalogue)
    fiche = boutique.get(f"/api/products/{produit['productId']}")
    assert fiche.status == 200
    assert fiche.json()["productId"] == produit["productId"]

    # La disponibilité ne vient PAS du catalogue (MongoDB) mais du Stock
    # (PostgreSQL) : deux bases, un lien logique vérifié par le code.
    dispo = boutique.get(f"/api/products/{produit['productId']}/availability")
    assert dispo.status == 200
    corps = dispo.json()
    assert "available" in corps or "totalAvailable" in corps, corps


def test_un_produit_inconnu_repond_404(boutique: Client) -> None:
    assert boutique.get("/api/products/999999").status == 404


def test_un_visiteur_anonyme_ne_peut_pas_commander(
    boutique: Client, catalogue: list[dict]
) -> None:
    """Commander exige un compte ; parcourir le catalogue, non.

    C'est le seul endroit du parcours où la session devient obligatoire. Avant
    l'ADR-015, un visiteur pouvait commander en tapant une référence client
    (`CUS-0000001`) — donc commander au nom de quelqu'un d'autre en la
    devinant.
    """
    produit = produit_abordable(catalogue)
    refus = boutique.post(
        "/api/orders",
        {"items": [{"productId": produit["productId"], "quantity": 1}]},
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert refus.status == 401, f"HTTP {refus.status} : {refus.texte[:200]}"
    assert "connectez-vous" in refus.texte.lower()


def test_commander_puis_suivre_sa_commande(acheteur: Client, catalogue: list[dict]) -> None:
    """Le parcours entier, dans un seul navigateur (un seul bocal à cookies)."""
    navigateur = acheteur
    produit = produit_abordable(catalogue)
    cle = str(uuid.uuid4())

    passage = navigateur.post(
        "/api/orders",
        {
            # Aucune identité envoyée par le navigateur : elle est lue dans la
            # session, côté serveur.
            "shippingCity": "Paris",
            "shippingRegion": "Île-de-France",
            "items": [{"productId": produit["productId"], "quantity": 1}],
        },
        entetes={"idempotency-key": cle},
    )
    assert passage.status == 201, f"HTTP {passage.status} : {passage.texte[:300]}"
    commande = passage.json()
    reference = commande["orderRef"]
    assert reference.startswith("ORD-")
    # La fiche client a été retrouvée ou créée par l'API Commandes : la
    # référence existe, et personne ne l'a saisie.
    assert commande["customerRef"].startswith("CUS-"), commande
    # Le montant est calculé par le serveur, à partir du prix du catalogue :
    # le navigateur n'a envoyé que des identifiants et des quantités.
    assert commande["totalCents"] == produit["priceCents"]
    assert commande["status"] in ("PAID", "CONFIRMED", "PENDING")

    # Le suivi marche : la référence a été déposée dans un cookie httpOnly.
    suivi = navigateur.get(f"/api/orders/{reference}")
    assert suivi.status == 200, f"HTTP {suivi.status} : {suivi.texte[:200]}"
    assert suivi.json()["orderRef"] == reference

    # Et la page de suivi s'ouvre.
    page = navigateur.get(f"/commande/{reference}")
    assert page.status == 200


def test_le_meme_passage_en_caisse_rejoue_ne_cree_pas_deux_commandes(
    acheteur: Client, catalogue: list[dict]
) -> None:
    """Idempotence : la clé est créée UNE fois par passage en caisse.

    Un double clic, un rechargement ou un réseau qui bégaie rejouent le même
    POST. Avec la même `Idempotency-Key`, `orders-service` renvoie la commande
    déjà créée au lieu d'en créer une seconde.
    """
    navigateur = acheteur
    produit = produit_abordable(catalogue)
    corps = {"items": [{"productId": produit["productId"], "quantity": 2}]}
    cle = str(uuid.uuid4())

    premier = navigateur.post("/api/orders", corps, entetes={"idempotency-key": cle})
    second = navigateur.post("/api/orders", corps, entetes={"idempotency-key": cle})

    assert premier.status == 201
    assert second.status in (200, 201), f"HTTP {second.status} : {second.texte[:200]}"
    assert premier.json()["orderRef"] == second.json()["orderRef"], (
        "Deux références différentes : la clé d'idempotence n'a pas été honorée."
    )

    # Et une clé DIFFÉRENTE sur le même panier crée bien une autre commande :
    # sinon le test ci-dessus passerait même si le service ignorait la clé.
    autre = navigateur.post("/api/orders", corps, entetes={"idempotency-key": str(uuid.uuid4())})
    assert autre.status == 201
    assert autre.json()["orderRef"] != premier.json()["orderRef"]


def test_un_autre_navigateur_ne_lit_pas_ma_commande(
    acheteur: Client, navigateurs: dict[str, Client], catalogue: list[dict]
) -> None:
    """Le trou que le compte technique ouvrirait, et qu'on a refermé.

    `svc-shop` a le droit de lire toutes les commandes. Si la boutique relayait
    n'importe quelle référence, il suffirait d'incrémenter `ORD-00010001` pour
    lire les commandes des autres. Le cookie `market_commandes` est la clôture.
    """
    produit = produit_abordable(catalogue)
    passage = acheteur.post(
        "/api/orders",
        {"items": [{"productId": produit["productId"], "quantity": 1}]},
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert passage.status == 201
    reference = passage.json()["orderRef"]

    curieux = navigateurs["analyst"]  # autre navigateur, autre compte
    refus = curieux.get(f"/api/orders/{reference}")
    assert refus.status == 403, (
        f"HTTP {refus.status} : une commande d'un autre navigateur doit être refusée."
    )
    # Le refus ne dit pas si la commande existe : sinon il servirait d'oracle.
    assert reference not in refus.texte


def test_une_reference_mal_formee_est_refusee_avant_tout_appel(boutique: Client) -> None:
    assert boutique.get("/api/orders/pas-une-reference").status == 400


def test_le_navigateur_n_envoie_aucun_prix(acheteur: Client, catalogue: list[dict]) -> None:
    """Un prix envoyé par le client serait ignoré : le serveur revalorise tout.

    C'est la vraie protection — pas la validation du formulaire, qu'on peut
    contourner avec `curl`.
    """
    navigateur = acheteur
    produit = produit_abordable(catalogue)
    passage = navigateur.post(
        "/api/orders",
        {
            # Et aussi : une identité envoyée par le navigateur est ignorée.
            "customerRef": "CUS-0000001",
            "customerEmail": "quelqun.dautre@market.test",
            "items": [{"productId": produit["productId"], "quantity": 1, "unitPriceCents": 1}],
            "totalCents": 1,
        },
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert passage.status == 201, f"HTTP {passage.status} : {passage.texte[:300]}"
    corps = passage.json()
    assert corps["totalCents"] == produit["priceCents"], (
        "Le prix envoyé par le navigateur a été pris en compte."
    )
    assert corps["customerRef"] != "CUS-0000001", (
        "Le navigateur a réussi à désigner un autre client que celui de la session."
    )


def test_un_panier_vide_est_refuse(acheteur: Client) -> None:
    refus = acheteur.post(
        "/api/orders",
        {"items": []},
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert refus.status in (400, 422), f"HTTP {refus.status} : {refus.texte[:200]}"


def test_une_quantite_absurde_est_refusee(acheteur: Client, catalogue: list[dict]) -> None:
    produit = produit_abordable(catalogue)
    refus = acheteur.post(
        "/api/orders",
        {"items": [{"productId": produit["productId"], "quantity": 0}]},
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert refus.status in (400, 422), f"HTTP {refus.status} : {refus.texte[:200]}"
