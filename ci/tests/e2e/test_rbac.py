"""401 et 403, rôle par rôle, **d'après les contrats** (volet 3, transverse).

Le principe de ces tests : ils ne contiennent aucune liste de droits. Ils lisent
`x-required-roles` dans les contrats OpenAPI et `@requireRoles` dans le schéma
GraphQL, puis vérifient que la plateforme s'y conforme. Une liste recopiée ici
finirait par mentir — et mentirait dans le sens rassurant.

Ce qui est vérifié pour chaque opération protégée :

- sans jeton → **401**, rendu par la **gateway** (ForwardAuth) ;
- avec un jeton dont le rôle n'est pas déclaré → **403**, rendu par le
  **service** lui-même ;
- avec un rôle déclaré → tout sauf 401 et 403 (200, 404, 503… peu importe : on
  teste le droit d'entrer, pas le contenu).

Seules les opérations de **lecture** sont jouées : une écriture (créer une
commande, modifier un stock) changerait l'état de la plateforme à chaque
exécution. Les écritures sont couvertes par les parcours de `test_boutique.py`
et `test_saga.py`.
"""
from __future__ import annotations

import re

import pytest
import yaml

from client import Client
from conftest import COMPTES, RACINE

CONTRATS = sorted((RACINE / "contracts" / "openapi").glob("*.v1.yaml"))

# Routes qu'on ne joue pas, et pourquoi.
IGNOREES = {
    # Sondes publiques, non routées par la gateway.
    "/health",
    "/ready",
    # Émet un jeton : testé par test_auth.py, et un appel ici fausserait la
    # limitation de débit de la connexion.
    "/v1/auth/login",
    "/v1/auth/refresh",
    "/v1/auth/logout",
    "/v1/auth/token",
    # Interne au ForwardAuth, volontairement non exposée.
    "/v1/auth/verify",
    "/.well-known/jwks.json",
}

ROLES_CONNUS = set(COMPTES)


def operations_lecture() -> list[tuple[str, str, str, frozenset[str]]]:
    """(service, operationId, chemin, rôles exigés) pour chaque GET protégé."""
    trouvees: list[tuple[str, str, str, frozenset[str]]] = []
    for contrat in CONTRATS:
        service = contrat.name.split(".")[0]
        document = yaml.safe_load(contrat.read_text(encoding="utf-8"))
        for chemin, operations in document.get("paths", {}).items():
            if chemin in IGNOREES:
                continue
            operation = operations.get("get")
            if not operation:
                continue
            roles = operation.get("x-required-roles")
            if not roles:
                continue  # route publique : rien à contrôler ici
            # Le dashboard est servi derrière le préfixe `/api` (middleware
            # `strip-api` de la gateway) : c'est l'URL publique qu'on appelle.
            prefixe = "/api" if service == "dashboard" else ""
            trouvees.append((service, operation["operationId"], prefixe + chemin, frozenset(roles)))
    return trouvees


def remplir(chemin: str) -> str:
    """Remplace les paramètres de chemin par des valeurs qui existent.

    Un 404 serait acceptable pour ce test (on ne vérifie que le droit d'entrer),
    mais des valeurs réelles évitent de confondre « route absente » et « route
    refusée » en lisant la sortie.
    """
    remplacements = {
        "{orderRef}": "ORD-00010001",
        "{productId}": "1",
        "{paymentId}": "00000000-0000-4000-8000-000000000000",
    }
    for motif, valeur in remplacements.items():
        chemin = chemin.replace(motif, valeur)
    return re.sub(r"\{[^}]+\}", "1", chemin)


OPERATIONS = operations_lecture()
CAS = [
    pytest.param(service, operation, chemin, roles, role, id=f"{operation}-{role}")
    for service, operation, chemin, roles in OPERATIONS
    for role in sorted(ROLES_CONNUS)
]


def test_des_operations_ont_bien_ete_lues() -> None:
    """Garde-fou : un glob cassé rendrait tous les tests suivants verts par magie."""
    assert len(OPERATIONS) >= 10, f"Seules {len(OPERATIONS)} opérations lues dans {CONTRATS}"


@pytest.mark.parametrize("service,operation,chemin,roles", [
    pytest.param(*cas, id=cas[1]) for cas in OPERATIONS
])
def test_sans_jeton_la_gateway_rend_401(
    url_gateway: str, service: str, operation: str, chemin: str, roles: frozenset[str]
) -> None:
    reponse = Client(url_gateway).get(remplir(chemin))
    assert reponse.status == 401, (
        f"{operation} ({chemin}) a répondu {reponse.status} sans jeton : "
        "la gateway doit rendre 401 avant d'atteindre le service."
    )


@pytest.mark.parametrize("service,operation,chemin,roles,role", CAS)
def test_le_role_decide_du_200_ou_du_403(
    url_gateway: str,
    jetons: dict[str, str],
    service: str,
    operation: str,
    chemin: str,
    roles: frozenset[str],
    role: str,
) -> None:
    reponse = Client(url_gateway, jeton=jetons[role]).get(remplir(chemin))

    if role in roles:
        assert reponse.status not in (401, 403), (
            f"{operation} refuse {role} ({reponse.status}) alors que le contrat l'autorise : "
            f"{sorted(roles)}"
        )
    else:
        assert reponse.status == 403, (
            f"{operation} a répondu {reponse.status} à {role}, qui n'est pas dans "
            f"{sorted(roles)} : le service doit rendre 403."
        )
        # Le refus est décrit en problem+json (RFC 9457), pas en HTML.
        assert "problem+json" in reponse.entetes.get("content-type", "").lower()


def test_un_analyste_ne_voit_aucun_paiement(analyste: Client) -> None:
    """Choix de moindre privilège : la donnée financière unitaire est réservée.

    Ce n'est pas dans le tableau du sujet, c'est une décision du projet. Un test
    la fige : si quelqu'un ajoute `analyst` aux paiements, il le saura ici.
    """
    assert analyste.get("/v1/payments").status == 403
    assert analyste.get("/v1/payments/00000000-0000-4000-8000-000000000000").status == 403


def test_un_gestionnaire_de_catalogue_ne_voit_pas_les_entrepots(
    gestionnaire_catalogue: Client,
) -> None:
    """Conforme au sujet : `GET /v1/warehouses` refuse `catalog_manager`."""
    assert gestionnaire_catalogue.get("/v1/warehouses").status == 403


def test_un_gestionnaire_de_catalogue_lit_les_stocks_mais_n_ecrit_pas(
    gestionnaire_catalogue: Client,
) -> None:
    assert gestionnaire_catalogue.get("/v1/inventory/low-stock").status == 200
    # Le corps est **valide** au regard du contrat : sans cela, un 400 de
    # validation pourrait se faire passer pour un contrôle de rôle réussi.
    refus = gestionnaire_catalogue.put("/v1/inventory/1", {"warehouseId": 1, "quantity": 1})
    assert refus.status == 403, f"HTTP {refus.status} : {refus.texte[:200]}"


def test_le_role_decide_aussi_champ_par_champ_en_graphql(
    analyste: Client, gestionnaire_catalogue: Client
) -> None:
    """GraphQL n'a qu'une route : le contrôle est donc PAR requête et PAR mutation.

    `/graphql` est routé **sans** ForwardAuth (il porte un champ public) : c'est
    le catalogue qui tranche, champ par champ. Un seul code HTTP 200 peut donc
    contenir un refus — il est dans `errors[].extensions.code`.
    """
    lecture = analyste.graphql("{ searchProducts(limit: 1) { total } }")
    assert lecture.status == 200
    assert "errors" not in lecture.json() or not lecture.json()["errors"]

    ecriture = analyste.graphql(
        """
        mutation { archiveProduct(productId: 1) { productId status } }
        """
    )
    codes = [
        erreur.get("extensions", {}).get("code") for erreur in ecriture.json().get("errors", [])
    ]
    assert "FORBIDDEN" in codes, (
        "Un analyste doit être refusé sur `archiveProduct` : "
        f"réponse {ecriture.status} / {ecriture.texte[:200]}"
    )

    # Le même champ, pour le rôle qui y a droit : on vérifie que le refus
    # ci-dessus vient du RÔLE et pas d'une erreur de requête.
    autorise = gestionnaire_catalogue.graphql("{ categories { category total } }")
    assert autorise.status == 200
    assert "categories" in autorise.json()["data"]


def test_un_champ_public_reste_lisible_sans_jeton(anonyme: Client) -> None:
    """La sonde `health` du catalogue est déclarée `@requireRoles(roles: [])`."""
    reponse = anonyme.graphql("{ health { status } }")
    assert reponse.status == 200
    assert reponse.json()["data"]["health"]["status"]


def test_un_refus_de_role_passe_avant_la_validation_du_corps(analyste: Client) -> None:
    """Le 403 ne dépend pas de ce qu'on envoie.

    Le contrôle de rôle est branché en `preValidation`, donc **avant** la
    validation du corps par le contrat. Avec l'ordre inverse, un appelant sans
    droit recevait un 400 qui lui détaillait le schéma attendu — il apprenait
    la forme d'une route qu'il n'a pas le droit d'appeler.
    """
    refus = analyste.put("/v1/inventory/1", {"nimporte": "quoi"})
    assert refus.status == 403, (
        f"HTTP {refus.status} : le rôle doit être contrôlé avant le corps. {refus.texte[:200]}"
    )


def test_un_refus_dit_quels_roles_sont_exiges(analyste: Client) -> None:
    """Le problem+json nomme les rôles attendus : c'est ce qu'affiche le front."""
    refus = analyste.get("/api/v1/dashboard/services")
    assert refus.status == 403
    corps = refus.json()
    assert corps["status"] == 403
    assert "admin" in corps.get("detail", ""), corps
    # Et il ne fuite rien : ni jeton, ni rôle présenté, ni adresse e-mail.
    texte = refus.texte.lower()
    for interdit in ("bearer", "eyj", "@market.test", "password"):
        assert interdit not in texte, f"Le refus laisse filtrer « {interdit} »"
