"""Montage commun des tests de bout en bout.

Ces tests parlent à la **plateforme réellement démarrée** (`python market.py up`) :
rien n'est simulé, aucun service n'est remplacé par un double. C'est le but —
vérifier que les morceaux tiennent ensemble, pas qu'ils tiennent seuls.

Deux portes d'entrée, et deux seulement :

- la **gateway** (`http://localhost:8080`), par où passent tous les appels
  d'API : c'est elle qui rend les 401 ;
- la **boutique** (`http://localhost:3000`), le front, qui n'appelle la gateway
  que depuis son BFF.

Aucun test ne joint un microservice en direct, ni une base de données : ce
serait contourner ce qu'on prétend démontrer.

Les mots de passe viennent de `.env`, lui-même produit par
`python market.py env` depuis `secrets/SECRETS.md`. Ils ne sont **jamais**
affichés : en cas d'échec de connexion, le test montre le code HTTP, pas le
secret.
"""
from __future__ import annotations

import os
import pathlib
import sys
import time
from collections.abc import Iterator, Mapping

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).parent))

from client import Client  # noqa: E402  (après l'ajout du chemin)

RACINE = pathlib.Path(__file__).resolve().parents[3]

# Les quatre comptes de démonstration, avec le rôle attendu. `service_account`
# n'est pas ici : il n'a pas de mot de passe, il s'authentifie en
# client_credentials (c'est le compte technique de la boutique).
COMPTES = {
    "admin": ("admin@market.test", "DEMO_ADMIN_PASSWORD"),
    "catalog_manager": ("catalog@market.test", "DEMO_CATALOG_PASSWORD"),
    "analyst": ("analyst@market.test", "DEMO_ANALYST_PASSWORD"),
    "logistics": ("logistics@market.test", "DEMO_LOGISTICS_PASSWORD"),
}


class Env(Mapping[str, str]):
    """Contenu de `.env`, avec un `repr` qui ne montre AUCUNE valeur.

    pytest affiche les variables locales et les fixtures d'un test en échec.
    Un `dict` ordinaire recracherait donc les mots de passe de démonstration et
    le sel de pseudonymisation dans la sortie de la CI, qui est archivée. Ce
    petit emballage est la seule raison d'être de cette classe.
    """

    def __init__(self, valeurs: dict[str, str]) -> None:
        self._valeurs = valeurs

    def __getitem__(self, cle: str) -> str:
        return self._valeurs[cle]

    def __iter__(self) -> Iterator[str]:
        return iter(self._valeurs)

    def __len__(self) -> int:
        return len(self._valeurs)

    def __repr__(self) -> str:
        return f"Env({len(self._valeurs)} variables de .env, valeurs masquées)"


@pytest.fixture(scope="session")
def env() -> Env:
    """Contenu de `.env`. Absent = la plateforme n'a jamais été démarrée."""
    fichier = RACINE / ".env"
    if not fichier.exists():
        pytest.skip("`.env` absent : lancez `python market.py env` puis `python market.py up`.")
    valeurs: dict[str, str] = {}
    for ligne in fichier.read_text(encoding="utf-8").splitlines():
        if "=" in ligne and not ligne.lstrip().startswith("#"):
            cle, valeur = ligne.split("=", 1)
            valeurs[cle.strip()] = valeur.strip()
    return Env(valeurs)


# `localhost` en local ; en CI, la plateforme tourne dans le service dind,
# joignable sous le nom `docker` (voir .gitlab-ci.yml).
HOTE = os.environ.get("MARKET_HOST", "localhost")


@pytest.fixture(scope="session")
def url_gateway(env: Env) -> str:
    return f"http://{HOTE}:{env.get('GATEWAY_PORT', '8080')}"


@pytest.fixture(scope="session")
def url_boutique(env: Env) -> str:
    return f"http://{HOTE}:{env.get('SHOP_PORT', '3000')}"


@pytest.fixture(scope="session", autouse=True)
def plateforme_demarree(url_gateway: str, url_boutique: str) -> None:
    """Garde-fou : on dit tout de suite si la plateforme n'est pas debout.

    Sans cela, les vingt tests suivants échoueraient tous sur un refus de
    connexion, et il faudrait lire la pile d'appels pour comprendre qu'il
    suffisait de lancer `python market.py up`.
    """
    for nom, base, sonde in (
        ("gateway", url_gateway, "/v1/auth/login"),
        ("boutique", url_boutique, "/"),
    ):
        try:
            # La gateway répond 400/405 sur /v1/auth/login sans corps : peu
            # importe, on vérifie qu'elle RÉPOND.
            Client(base).get(sonde)
        except OSError as erreur:
            pytest.skip(f"{nom} injoignable sur {base} ({erreur}) : lancez `python market.py up`.")


def connexion(url_gateway: str, email: str, motdepasse: str, essais: int = 4):
    """Se connecte, en respectant la limitation de débit de la gateway.

    `/v1/auth/login` est limité à 10 appels par minute (middleware
    `rate-limit-login`) — une protection réelle contre le bourrage de mots de
    passe, que la suite de tests déclenche elle-même. On attend le délai
    annoncé par `Retry-After` au lieu de l'affaiblir pour les tests.

    `__tracebackhide__` masque ce cadre d'appel dans les rapports pytest :
    sans lui, l'échec afficherait le mot de passe reçu en paramètre.
    """
    __tracebackhide__ = True
    reponse = Client(url_gateway).post(
        "/v1/auth/login", {"email": email, "password": motdepasse}
    )
    if reponse.status == 429 and essais > 1:
        attente = int(reponse.entetes.get("retry-after") or 3) + 1
        time.sleep(attente)
        return connexion(url_gateway, email, motdepasse, essais - 1)
    return reponse


def _jeton(url_gateway: str, email: str, motdepasse: str) -> str:
    __tracebackhide__ = True
    reponse = connexion(url_gateway, email, motdepasse)
    if reponse.status != 200:
        pytest.fail(
            f"Connexion de {email} refusée (HTTP {reponse.status}). "
            "Mot de passe à jour dans .env ? (`python market.py env`)"
        )
    return reponse.json()["accessToken"]


@pytest.fixture(scope="session")
def jetons(url_gateway: str, env: Env) -> dict[str, str]:
    """Un jeton par rôle, obtenu une seule fois (ils durent 15 minutes)."""
    obtenus: dict[str, str] = {}
    for role, (email, variable) in COMPTES.items():
        if variable not in env:
            pytest.skip(f"{variable} absent de .env : `python market.py env`.")
        obtenus[role] = _jeton(url_gateway, email, env[variable])
    return obtenus


@pytest.fixture
def anonyme(url_gateway: str) -> Client:
    """Appelant sans jeton : sert à vérifier les 401 de la gateway."""
    return Client(url_gateway)


@pytest.fixture
def admin(url_gateway: str, jetons: dict[str, str]) -> Client:
    return Client(url_gateway, jeton=jetons["admin"])


@pytest.fixture
def analyste(url_gateway: str, jetons: dict[str, str]) -> Client:
    return Client(url_gateway, jeton=jetons["analyst"])


@pytest.fixture
def gestionnaire_catalogue(url_gateway: str, jetons: dict[str, str]) -> Client:
    return Client(url_gateway, jeton=jetons["catalog_manager"])


@pytest.fixture
def logistique(url_gateway: str, jetons: dict[str, str]) -> Client:
    return Client(url_gateway, jeton=jetons["logistics"])


@pytest.fixture
def boutique(url_boutique: str) -> Client:
    """Navigateur anonyme sur la boutique : son propre bocal à cookies."""
    return Client(url_boutique)


def connexion_boutique(url_boutique: str, role: str, env: Env, essais: int = 5) -> Client:
    """Un navigateur connecté à la boutique sous `role`, cookies compris.

    Même précaution que `connexion` : `/v1/auth/login` est limité à 10 appels
    par minute et la boutique relaie ce 429. On patiente au lieu de desserrer
    la limite pour les tests — c'est une protection réelle, pas une gêne.
    """
    __tracebackhide__ = True
    email, variable = COMPTES[role]
    navigateur = Client(url_boutique)
    for reste in range(essais, 0, -1):
        reponse = navigateur.post("/api/auth/login", {"email": email, "password": env[variable]})
        if reponse.status == 200:
            setattr(navigateur, "profil", reponse.json())
            return navigateur
        if reponse.status == 429 and reste > 1:
            time.sleep(7)
            continue
        pytest.fail(f"Connexion de {role} refusée par la boutique (HTTP {reponse.status}).")
    raise AssertionError("inatteignable")


@pytest.fixture(scope="session")
def navigateurs(url_boutique: str, env: Env) -> dict[str, Client]:
    """Un navigateur connecté par rôle, ouvert UNE fois pour toute la session.

    Se reconnecter à chaque test épuiserait la limitation de débit de la
    connexion ; un vrai navigateur ne se reconnecte pas non plus entre deux
    clics.
    """
    return {role: connexion_boutique(url_boutique, role, env) for role in COMPTES}
