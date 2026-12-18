"""Le dashboard dans le front unique : connexion, onglets, refus (ADR-011).

Ces tests passent par la **boutique** (`http://localhost:3000`), comme un
navigateur. Ils vérifient les trois promesses de l'ADR-011 :

1. le jeton n'est **jamais** visible depuis la page : il vit dans un cookie
   `httpOnly`, et c'est le serveur Next qui le présente à la gateway ;
2. les onglets affichés viennent d'`allowedTabs`, calculé par le serveur ;
3. **masquer un onglet n'est pas le contrôle** : forcer l'URL d'un onglet
   interdit affiche l'écran, mais les données reviennent en **403**, rendu par
   le service appelé.

Le troisième point est le plus important, et c'est celui qu'une démonstration
« l'onglet n'apparaît pas » ne prouve pas.
"""
from __future__ import annotations

import pytest

from client import Client
from conftest import COMPTES, Env, connexion_boutique

# Correspondance onglet → route de données, telle que le BFF l'autorise
# (`ui/shop/src/app/api/dashboard/[...chemin]/route.ts`).
ROUTES_PAR_ONGLET = {
    "overview": "/api/dashboard/summary",
    "orders": "/api/dashboard/orders?limit=5",
    "logistics": "/api/dashboard/logistics",
    "observability": "/api/dashboard/services",
}

PAGES = {
    "overview": "/dashboard",
    "orders": "/dashboard/commandes",
    "catalog": "/dashboard/catalogue",
    "logistics": "/dashboard/logistique",
    "observability": "/dashboard/observabilite",
}


@pytest.fixture
def connecte(navigateurs: dict[str, Client], request: pytest.FixtureRequest) -> Client:
    """Le navigateur déjà connecté sous le rôle demandé (fixture `navigateurs`)."""
    return navigateurs[request.param]


def test_le_dashboard_renvoie_un_visiteur_vers_la_connexion(boutique: Client) -> None:
    """Sans cookie de session, la page n'est même pas construite.

    Ce n'est pas une protection des données (il n'y en a aucune dans la page),
    c'est du confort : l'écran utile est la page de connexion.
    """
    page = boutique.get("/dashboard")
    # `redirect()` de Next suit la redirection côté serveur : on arrive sur la
    # page de connexion, et le formulaire y est.
    assert page.status == 200
    assert "connexion" in page.texte.lower() or "mot de passe" in page.texte.lower()


def test_le_profil_dit_que_personne_n_est_connecte(boutique: Client) -> None:
    """Sans session : 200 { connected: false }, et SURTOUT aucun profil.

    « Il n'y a pas de session » est une réponse valable à « qui est
    connecté ? » ; ce qui compte est qu'aucun rôle ni onglet ne soit servi."""
    reponse = boutique.get("/api/auth/me")
    assert reponse.status == 200
    corps = reponse.json()
    assert corps.get("connected") is False
    assert "roles" not in corps and "allowedTabs" not in corps


def test_une_route_de_donnees_est_refusee_sans_session(boutique: Client) -> None:
    """Le BFF ne prête pas le compte technique aux écrans du dashboard.

    `svc-shop` sert la vitrine. Si le BFF l'utilisait aussi pour le dashboard,
    n'importe quel visiteur lirait les agrégats sans se connecter.
    """
    refus = boutique.get("/api/dashboard/summary")
    assert refus.status == 401, f"HTTP {refus.status} : {refus.texte[:200]}"


@pytest.mark.parametrize("connecte", sorted(COMPTES), indirect=True)
def test_la_connexion_pose_un_cookie_illisible_par_la_page(connecte: Client) -> None:
    cookies = {cookie.name: cookie for cookie in connecte.cookies}
    assert "market_session" in cookies, f"Cookies posés : {sorted(cookies)}"
    session = cookies["market_session"]
    # httpOnly n'est pas lisible depuis `http.cookiejar` : on lit l'attribut
    # brut tel que le serveur l'a envoyé.
    assert session.has_nonstandard_attr("HttpOnly") or session.has_nonstandard_attr("httponly"), (
        "Le cookie de session doit être httpOnly : sinon un script de la page le lit."
    )
    # Et le jeton n'est pas rendu dans le corps de la réponse de connexion.
    profil = connecte.profil  # type: ignore[attr-defined]
    assert "accessToken" not in profil, sorted(profil)
    assert "refreshToken" not in profil, sorted(profil)


@pytest.mark.parametrize("connecte", sorted(COMPTES), indirect=True)
def test_les_onglets_viennent_du_serveur(connecte: Client) -> None:
    moi = connecte.get("/api/auth/me")
    assert moi.status == 200
    corps = moi.json()
    assert corps["allowedTabs"], corps
    # L'onglet « vue d'ensemble » est commun aux quatre rôles humains.
    assert "overview" in corps["allowedTabs"]
    # Aucune donnée sensible dans le profil : ni jeton, ni mot de passe.
    texte = moi.texte.lower()
    assert "password" not in texte
    assert "eyj" not in texte  # début d'un JWT encodé en base64url


@pytest.mark.parametrize("connecte", sorted(COMPTES), indirect=True)
def test_chaque_onglet_autorise_sert_vraiment_des_donnees(connecte: Client) -> None:
    autorises = set(connecte.get("/api/auth/me").json()["allowedTabs"])
    for onglet, route in ROUTES_PAR_ONGLET.items():
        if onglet not in autorises:
            continue
        reponse = connecte.get(route)
        assert reponse.status not in (401, 403), (
            f"L'onglet {onglet} est annoncé autorisé mais la donnée revient "
            f"en {reponse.status} : l'écran promettrait un contenu vide."
        )
        # 503 est acceptable : le relevé n'est pas publié (Spark pas lancé).
        assert reponse.status in (200, 503), f"HTTP {reponse.status} : {reponse.texte[:200]}"


@pytest.mark.parametrize("connecte", sorted(COMPTES), indirect=True)
def test_forcer_l_url_d_un_onglet_interdit_donne_un_403_sur_les_donnees(
    connecte: Client,
) -> None:
    """Le cœur de la démonstration RBAC du front.

    La page s'ouvre — c'est normal, elle ne contient rien. C'est la **donnée**
    qui est refusée, par le service, pas par l'interface.
    """
    autorises = set(connecte.get("/api/auth/me").json()["allowedTabs"])
    interdits = [onglet for onglet in ROUTES_PAR_ONGLET if onglet not in autorises]
    if not interdits:
        pytest.skip("Ce rôle a accès à tous les onglets testés (admin).")

    for onglet in interdits:
        page = connecte.get(PAGES[onglet])
        assert page.status == 200, (
            f"La page {PAGES[onglet]} doit s'ouvrir : le contrôle n'est pas l'affichage."
        )
        refus = connecte.get(ROUTES_PAR_ONGLET[onglet])
        assert refus.status == 403, (
            f"L'onglet {onglet} devrait revenir en 403 pour ce rôle : HTTP {refus.status}."
        )


def test_seul_admin_voit_l_observabilite(navigateurs: dict[str, Client]) -> None:
    """Un cas nommé, pour la soutenance : l'analyste et l'admin côte à côte."""
    # 503 est acceptable pour l'admin : la santé des services est lue dans
    # Prometheus, qui n'est pas forcément démarré. Ce qui compte est la
    # différence entre les deux rôles.
    assert navigateurs["admin"].get("/api/dashboard/services").status in (200, 503)
    assert navigateurs["analyst"].get("/api/dashboard/services").status == 403


def test_la_deconnexion_efface_la_session(url_boutique: str, env: Env) -> None:
    """Sa propre session : se déconnecter casserait celle que partagent les
    autres tests."""
    navigateur = connexion_boutique(url_boutique, "logistics", env)
    assert navigateur.get("/api/auth/me").status == 200
    assert navigateur.post("/api/auth/logout").status in (200, 204)
    apres = navigateur.get("/api/auth/me")
    assert apres.status == 200 and apres.json().get("connected") is False, (
        "Le cookie de session doit être effacé par la déconnexion."
    )


@pytest.mark.parametrize("connecte", ["admin"], indirect=True)
def test_le_bff_n_est_pas_un_relais_ouvert(connecte: Client) -> None:
    """Le catch-all `/api/dashboard/*` ne relaie qu'une liste fermée de routes.

    Sans cette liste, le navigateur choisirait l'URL appelée **avec le jeton de
    l'utilisateur** : `/api/dashboard/../admin/users` deviendrait une porte
    d'entrée vers l'API d'administration.
    """
    for chemin in (
        "/api/dashboard/admin/users",
        "/api/dashboard/payments",
        "/api/dashboard/inventory/1",
    ):
        reponse = connecte.get(chemin)
        assert reponse.status == 404, (
            f"{chemin} a répondu {reponse.status} : le relais doit ignorer "
            "toute route non déclarée, même pour un admin."
        )
