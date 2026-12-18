"""Erreurs renvoyées au format `application/problem+json` (RFC 9457).

Même forme que les microservices Node : un client (le front, la CI, curl) lit
`status`, `title`, `detail` de la même façon partout.
"""
from __future__ import annotations

from typing import Any

BASE = "https://market.local/problems"


class ProblemError(Exception):
    def __init__(self, status: int, type_: str, title: str, detail: str, **extensions: Any) -> None:
        super().__init__(detail)
        self.status = status
        self.type = f"{BASE}/{type_}"
        self.title = title
        self.detail = detail
        self.extensions = extensions

    def body(self, instance: str) -> dict[str, Any]:
        return {
            "type": self.type,
            "title": self.title,
            "status": self.status,
            "detail": self.detail,
            "instance": instance,
            **self.extensions,
        }


class Unauthorized(ProblemError):
    def __init__(self, detail: str = "Jeton Bearer absent ou invalide.") -> None:
        super().__init__(401, "unauthorized", "Authentification requise", detail)


class Forbidden(ProblemError):
    def __init__(self, required_roles: tuple[str, ...]) -> None:
        super().__init__(
            403,
            "forbidden",
            "Accès refusé",
            f"Rôle requis : {', '.join(required_roles)}.",
            requiredRoles=list(required_roles),
        )


class BadRequest(ProblemError):
    def __init__(self, detail: str) -> None:
        super().__init__(400, "validation-error", "Requête invalide", detail)


class Unavailable(ProblemError):
    """503 : le relevé n'a pas encore été publié par Spark.

    Choix assumé : on ne renvoie pas un tableau vide, qui s'afficherait comme une
    vraie mesure à zéro sur l'écran.
    """

    def __init__(self, detail: str) -> None:
        super().__init__(503, "snapshot-unavailable", "Relevé indisponible", detail)
