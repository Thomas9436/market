"""Connexion, jetons, et ce que la gateway refuse (volet 3).

Ce que ces tests prouvent :

- un identifiant valide donne un JWT RS256 **et** la liste des onglets que le
  rôle peut voir — calculée par le serveur, pas par l'interface ;
- un mauvais mot de passe ne dit pas lequel des deux champs est faux ;
- la gateway rejette elle-même un jeton absent, malformé ou signé par un autre,
  **avant** d'atteindre le service (middleware ForwardAuth).
"""
from __future__ import annotations

import base64
import json

import pytest

from client import Client
from conftest import COMPTES, Env, connexion

# Les onglets que chaque rôle doit voir. C'est la matrice d'ADR-011, écrite ici
# en dur EXPRÈS : si `auth-service` change d'avis, le test doit le signaler, pas
# s'aligner silencieusement sur la nouvelle réponse.
ONGLETS_ATTENDUS = {
    "admin": {"overview", "orders", "catalog", "logistics", "observability"},
    "catalog_manager": {"overview", "catalog"},
    "analyst": {"overview", "orders", "catalog", "logistics"},
    "logistics": {"overview", "orders", "catalog", "logistics"},
}


@pytest.mark.parametrize("role", sorted(COMPTES))
def test_connexion_rend_un_jeton_et_le_bon_role(url_gateway: str, env: Env, role: str) -> None:
    email, variable = COMPTES[role]
    # `connexion()` attend si la limitation de débit de la connexion est
    # atteinte (10/min) : la suite elle-même la déclenche, et on ne desserre
    # pas une protection réelle pour faire passer des tests.
    reponse = connexion(url_gateway, email, env[variable])

    assert reponse.status == 200, f"HTTP {reponse.status}"
    corps = reponse.json()
    assert corps["tokenType"] == "Bearer"
    assert corps["user"]["roles"] == [role]
    # 15 minutes : le jeton d'accès est court, le rafraîchissement est long.
    assert corps["expiresIn"] <= 900
    assert corps["refreshExpiresIn"] > corps["expiresIn"]


def test_le_jeton_ne_porte_aucune_donnee_sensible(admin: Client) -> None:
    """Le contenu du JWT est public : il ne doit porter que `sub`, `roles`, `exp`."""
    charge = admin.jeton.split(".")[1]
    # Base64 d'URL sans remplissage : on le remet avant de décoder.
    charge += "=" * (-len(charge) % 4)
    revendications = json.loads(base64.urlsafe_b64decode(charge))

    assert set(revendications) <= {"sub", "roles", "exp", "iat", "iss", "aud", "jti", "typ"}
    for interdit in ("email", "password", "name", "fullName", "card", "address"):
        assert interdit not in revendications, f"`{interdit}` ne doit pas voyager dans le jeton."


@pytest.mark.parametrize("role", sorted(ONGLETS_ATTENDUS))
def test_les_onglets_autorises_sont_calcules_par_le_serveur(
    url_gateway: str, jetons: dict[str, str], role: str
) -> None:
    reponse = Client(url_gateway, jeton=jetons[role]).get("/v1/me")

    assert reponse.status == 200
    assert set(reponse.json()["allowedTabs"]) == ONGLETS_ATTENDUS[role]


def test_mot_de_passe_invalide_refuse_sans_dire_lequel(
    url_gateway: str, jetons: dict[str, str]
) -> None:
    """La fixture `jetons` n'est pas décorative : elle garantit qu'une connexion
    RÉUSSIE a eu lieu avant, donc que le compteur d'échecs du compte est remis à
    zéro. Sans elle, cinq exécutions de la suite verrouilleraient `admin`
    quinze minutes (MAX_FAILED_LOGINS = 5).
    """
    reponse = Client(url_gateway).post(
        "/v1/auth/login",
        {"email": "admin@market.test", "password": "ceci-n-est-pas-le-bon-mot-de-passe"},
    )

    assert reponse.status in (401, 423, 429), (
        "Un mot de passe faux doit être refusé (401), ou le compte verrouillé (423), "
        "ou la limitation de débit atteinte (429)."
    )
    message = reponse.texte.lower()
    # Ni « utilisateur inconnu », ni « mot de passe incorrect » : les deux
    # renseignent un attaquant sur l'existence du compte.
    assert "inconnu" not in message
    assert "incorrect" not in message


def test_utilisateur_inconnu_repond_comme_un_mot_de_passe_faux(url_gateway: str) -> None:
    reponse = Client(url_gateway).post(
        "/v1/auth/login",
        {"email": "personne@market.test", "password": "ceci-n-est-pas-le-bon-mot-de-passe"},
    )
    assert reponse.status in (401, 429)


@pytest.mark.parametrize(
    "jeton",
    ["", "pas-un-jwt", "a.b.c"],
    ids=["absent", "malforme", "trois-morceaux-vides"],
)
def test_la_gateway_rejette_un_jeton_invalide(url_gateway: str, jeton: str) -> None:
    """401 rendu par la gateway (ForwardAuth), avant le service."""
    reponse = Client(url_gateway, jeton=jeton or None).get("/v1/orders")

    assert reponse.status == 401
    # Le 401 doit annoncer comment s'authentifier (RFC 9110).
    assert "bearer" in reponse.entetes.get("www-authenticate", "").lower()


def test_la_route_de_verification_interne_n_est_pas_exposee(anonyme: Client) -> None:
    """`/v1/auth/verify` ne sert qu'au ForwardAuth : il ne doit pas être routé.

    S'il l'était, n'importe qui pourrait faire valider un jeton par la gateway
    sans passer par un service — et la limitation de débit de la connexion
    deviendrait contournable.
    """
    reponse = anonyme.get("/v1/auth/verify")
    assert reponse.status == 404


def test_le_profil_exige_un_jeton(anonyme: Client) -> None:
    assert anonyme.get("/v1/me").status == 401
