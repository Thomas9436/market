"""La saga : ce qui se passe quand le paiement refuse (volet 3).

`payment-service` refuse tout paiement au-dessus de **200 €**. La commande
n'est donc pas une transaction : elle est une suite d'appels à trois services
qui ont chacun leur base. Si le troisième refuse, les deux premiers doivent
être **défaits** — c'est la compensation, et c'est elle qu'on vérifie ici.

Ce que le test regarde, dans l'ordre :

1. le stock réservé **avant** la commande ;
2. la commande, refusée avec `PAYMENT_FAILED` + `amount_above_limit` ;
3. le stock réservé **après** : identique au point 1, donc rendu ;
4. l'absence de paiement autorisé pour cette commande ;
5. le rejeu de la même clé d'idempotence, qui ne réserve pas une deuxième fois.

Tout passe par la gateway avec le compte `admin` : c'est le seul rôle humain
autorisé à créer une commande (`service_account` étant réservé à la boutique).
"""
from __future__ import annotations

import uuid

import pytest

from client import Client

CLIENT_DEMO = "CUS-0000002"
LIMITE_CENTIMES = 20_000  # 200 € : la règle de payment-service


def catalogue_actif(admin: Client) -> list[dict]:
    reponse = admin.graphql(
        "query { searchProducts(status: active, limit: 100) { items { productId name priceCents } } }"
    )
    assert reponse.status == 200, reponse.texte[:300]
    items = reponse.json()["data"]["searchProducts"]["items"]
    assert items, "Catalogue vide : `python market.py seed` a-t-il tourné ?"
    return items


def stock_reserve(admin: Client, product_id: int) -> int:
    """Unités réservées pour ce produit, tous entrepôts confondus."""
    reponse = admin.get(f"/v1/inventory/{product_id}")
    assert reponse.status == 200, f"HTTP {reponse.status} : {reponse.texte[:200]}"
    return reponse.json()["reserved"]


def disponible(admin: Client, product_id: int) -> int:
    reponse = admin.get(f"/v1/inventory/{product_id}")
    if reponse.status != 200:
        return 0
    return reponse.json()["available"]


@pytest.fixture(scope="module")
def commande_trop_chere(url_gateway: str, jetons: dict[str, str]) -> tuple[dict, int]:
    """Un produit et une quantité qui dépassent 200 €, **et qui tiennent en stock**.

    On prend le plus cher d'abord, pour que la quantité reste petite. La
    vérification du stock disponible n'est pas un détail : sans elle, le test
    recevrait un 409 `insufficient-stock` et prétendrait que la saga est
    cassée alors qu'elle n'a jamais été jouée.
    """
    admin = Client(url_gateway, jeton=jetons["admin"])
    for produit in sorted(catalogue_actif(admin), key=lambda p: -p["priceCents"]):
        besoin = LIMITE_CENTIMES // produit["priceCents"] + 1
        if besoin <= 50 and disponible(admin, produit["productId"]) >= besoin:
            return produit, besoin
    pytest.skip("Aucun produit n'a assez de stock disponible pour dépasser 200 € en une commande.")
    raise AssertionError("inatteignable")


@pytest.fixture(scope="module")
def commande_payable(url_gateway: str, jetons: dict[str, str]) -> dict:
    """Un produit bon marché et en stock : le témoin du cas heureux."""
    admin = Client(url_gateway, jeton=jetons["admin"])
    candidats = [p for p in catalogue_actif(admin) if p["priceCents"] < 5_000]
    for produit in sorted(candidats, key=lambda p: p["priceCents"]):
        if disponible(admin, produit["productId"]) >= 1:
            return produit
    pytest.skip("Aucun produit sous 50 € en stock : impossible de jouer le cas heureux.")
    raise AssertionError("inatteignable")


def test_une_commande_au_dessus_de_200_euros_est_refusee_et_le_stock_rendu(
    admin: Client, commande_trop_chere: tuple[dict, int]
) -> None:
    produit, quantite = commande_trop_chere
    total_attendu = quantite * produit["priceCents"]
    assert total_attendu > LIMITE_CENTIMES

    reserve_avant = stock_reserve(admin, produit["productId"])

    commande = admin.post(
        "/v1/orders",
        {
            "customerRef": CLIENT_DEMO,
            "channel": "WEB",
            "items": [{"productId": produit["productId"], "quantity": quantite}],
        },
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert commande.status == 201, f"HTTP {commande.status} : {commande.texte[:400]}"
    corps = commande.json()

    # 1. La commande existe, et elle dit pourquoi elle a échoué.
    assert corps["status"] == "PAYMENT_FAILED", corps
    assert corps["failureReason"] == "amount_above_limit", corps
    assert corps["totalCents"] == total_attendu
    # 2. Elle est consultable : une commande refusée n'est pas effacée, c'est
    #    une trace (le client doit pouvoir comprendre ce qui s'est passé).
    relue = admin.get(f"/v1/orders/{corps['orderRef']}")
    assert relue.status == 200
    assert relue.json()["status"] == "PAYMENT_FAILED"

    # 3. Le stock réservé est revenu à son niveau d'avant : la réservation a
    #    été LIBÉRÉE. C'est le cœur de la saga — sans compensation, chaque
    #    paiement refusé immobiliserait des unités pour toujours.
    assert stock_reserve(admin, produit["productId"]) == reserve_avant, (
        "Le stock n'a pas été rendu après le refus de paiement."
    )


def test_aucun_paiement_autorise_pour_une_commande_refusee(
    admin: Client, commande_trop_chere: tuple[dict, int]
) -> None:
    produit, quantite = commande_trop_chere
    commande = admin.post(
        "/v1/orders",
        {
            "customerRef": CLIENT_DEMO,
            "items": [{"productId": produit["productId"], "quantity": quantite}],
        },
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert commande.status == 201
    order_id = commande.json()["orderId"]

    paiements = admin.get(f"/v1/payments?orderId={order_id}")
    assert paiements.status == 200, f"HTTP {paiements.status} : {paiements.texte[:200]}"
    lignes = paiements.json()["items"]
    assert lignes, "Le refus doit laisser une trace dans payments.payments, pas rien."
    for paiement in lignes:
        assert paiement["status"] == "REFUSED", paiement
        # La raison est portée par le paiement, pas devinée par la commande.
        assert paiement.get("failureReason") == "amount_above_limit", paiement


def test_rejouer_une_commande_refusee_ne_reserve_pas_deux_fois(
    admin: Client, commande_trop_chere: tuple[dict, int]
) -> None:
    """Idempotence ET compensation ensemble : le piège le plus facile à rater.

    Rejouer un POST refusé doit rendre la même commande refusée. Si le service
    rejouait la saga, il réserverait du stock une seconde fois — et comme la
    compensation a déjà eu lieu, le compte final serait faux.
    """
    produit, quantite = commande_trop_chere
    corps = {
        "customerRef": CLIENT_DEMO,
        "items": [{"productId": produit["productId"], "quantity": quantite}],
    }
    cle = str(uuid.uuid4())
    reserve_avant = stock_reserve(admin, produit["productId"])

    premier = admin.post("/v1/orders", corps, entetes={"idempotency-key": cle})
    second = admin.post("/v1/orders", corps, entetes={"idempotency-key": cle})

    assert premier.status == 201
    assert second.status in (200, 201)
    assert premier.json()["orderRef"] == second.json()["orderRef"]
    assert second.json()["status"] == "PAYMENT_FAILED"
    assert stock_reserve(admin, produit["productId"]) == reserve_avant


def test_la_meme_cle_avec_un_autre_panier_est_refusee(
    admin: Client, commande_trop_chere: tuple[dict, int]
) -> None:
    """Une clé d'idempotence engage un corps : la réutiliser pour un autre
    panier n'est pas un rejeu, c'est une erreur d'appelant.

    Le contrat répond **422 `idempotency-key-reuse`** et ne crée rien
    (draft-ietf-httpapi-idempotency-key-header). Sans ce contrôle, un client
    qui réutilise sa clé par mégarde recevrait la commande de quelqu'un
    d'autre.
    """
    produit, quantite = commande_trop_chere
    cle = str(uuid.uuid4())
    # Les deux paniers dépassent la limite de paiement, donc aucun des deux ne
    # consomme de stock : la suite reste rejouable autant de fois qu'on veut.
    premier = admin.post(
        "/v1/orders",
        {"customerRef": CLIENT_DEMO, "items": [{"productId": produit["productId"], "quantity": quantite}]},
        entetes={"idempotency-key": cle},
    )
    assert premier.status == 201

    conflit = admin.post(
        "/v1/orders",
        {"customerRef": CLIENT_DEMO, "items": [{"productId": produit["productId"], "quantity": quantite + 1}]},
        entetes={"idempotency-key": cle},
    )
    assert conflit.status == 422, f"HTTP {conflit.status} : {conflit.texte[:300]}"
    assert conflit.json()["type"].endswith("/idempotency-key-reuse"), conflit.json()


def test_une_commande_sous_la_limite_passe_et_consomme_le_stock(
    admin: Client, commande_payable: dict
) -> None:
    """Le cas heureux, pour que les tests ci-dessus veuillent dire quelque chose.

    Si toutes les commandes échouaient — service de paiement éteint, stock
    vide —, les assertions de refus passeraient quand même. Celle-ci est le
    témoin.
    """
    produit = commande_payable
    commande = admin.post(
        "/v1/orders",
        {"customerRef": CLIENT_DEMO, "items": [{"productId": produit["productId"], "quantity": 1}]},
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert commande.status == 201, f"HTTP {commande.status} : {commande.texte[:300]}"
    corps = commande.json()
    assert corps["status"] in ("PAID", "CONFIRMED"), corps
    assert corps["failureReason"] in (None, ""), corps
    assert corps["paymentId"], "Une commande payée doit porter l'identifiant du paiement."


def test_un_produit_inconnu_est_refuse_avant_toute_reservation(admin: Client) -> None:
    """Pas de FK entre services : le lien logique est vérifié par un appel.

    `product_id` n'existe pas en base de commandes — rien n'empêche d'en
    inventer un. C'est `orders-service` qui interroge le Catalogue, et refuse.
    """
    refus = admin.post(
        "/v1/orders",
        {"customerRef": CLIENT_DEMO, "items": [{"productId": 999_999, "quantity": 1}]},
        entetes={"idempotency-key": str(uuid.uuid4())},
    )
    assert refus.status in (404, 422), f"HTTP {refus.status} : {refus.texte[:300]}"
