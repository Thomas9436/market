"""401 / 403 de l'API Dashboard.

Rappel de la règle du projet : la gateway décide le **401** (jeton absent,
invalide ou expiré, middleware ForwardAuth) et chaque service décide le **403**
(rôle insuffisant). Ce service revérifie malgré tout la signature du jeton : il
est joignable directement sur le réseau Docker, et les en-têtes `X-Auth-*`
posés par Traefik ne sont pas une preuve (défense en profondeur).

Les rôles acceptés viennent du contrat (`contract.py`), pas d'une liste écrite
ici.
"""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass

import jwt
from fastapi import Request

from contract import Operation
from problems import Forbidden, Unauthorized

log = logging.getLogger("dashboard-api.security")

JWKS_URL = os.environ.get("JWKS_URL", "http://auth-service:3000/.well-known/jwks.json")
JWT_ISSUER = os.environ.get("JWT_ISSUER", "market-auth")
JWT_AUDIENCE = os.environ.get("JWT_AUDIENCE", "market")

# La JWKS est mise en cache : une rotation de clé est reprise au plus tard au
# bout de 10 minutes, sans un appel réseau par requête.
_jwks = jwt.PyJWKClient(JWKS_URL, cache_keys=True, lifespan=600)


@dataclass(frozen=True)
class AuthContext:
    sub: str
    roles: tuple[str, ...]


def jwks_reachable() -> bool:
    """Sonde de `/ready` : sans JWKS, aucun jeton ne pourrait être validé."""
    try:
        _jwks.fetch_data()
        return True
    except Exception as err:  # noqa: BLE001 — la sonde ne doit jamais lever
        log.warning("JWKS injoignable : %s", err)
        return False


def _bearer(header: str | None) -> str:
    if not header:
        raise Unauthorized("Jeton Bearer absent.")
    morceaux = header.split(" ", 1)
    if len(morceaux) != 2 or morceaux[0].lower() != "bearer" or not morceaux[1].strip():
        raise Unauthorized("En-tête Authorization mal formé (attendu : Bearer <jeton>).")
    return morceaux[1].strip()


def verify_token(token: str) -> AuthContext:
    try:
        cle = _jwks.get_signing_key_from_jwt(token)
        charge = jwt.decode(
            token,
            cle.key,
            algorithms=["RS256"],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
            options={"require": ["exp", "sub", "iss", "aud"]},
        )
    except Exception as err:  # noqa: BLE001
        # Le détail reste dans les logs : le client n'apprend pas POURQUOI son
        # jeton est refusé (pas d'aide à la falsification).
        log.warning("Jeton refusé (%s)", type(err).__name__)
        raise Unauthorized("Jeton invalide ou expiré.") from err

    roles = charge.get("roles")
    roles = tuple(r for r in roles if isinstance(r, str)) if isinstance(roles, list) else ()
    if not roles:
        raise Unauthorized("Jeton sans rôle utilisable.")
    return AuthContext(sub=str(charge["sub"]), roles=roles)


def authorize(operation: Operation):
    """Construit la dépendance FastAPI qui protège UNE opération du contrat."""

    def dependance(request: Request) -> AuthContext:
        auth = verify_token(_bearer(request.headers.get("authorization")))
        request.state.auth = auth
        if not set(auth.roles) & set(operation.required_roles):
            raise Forbidden(operation.required_roles)
        return auth

    return dependance
