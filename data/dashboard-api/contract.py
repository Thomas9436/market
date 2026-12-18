"""Lecture du contrat OpenAPI : source unique des droits de ce service.

Le contrat (`contracts/openapi/dashboard.v1.yaml`) est monté en lecture seule
dans le conteneur. Les rôles exigés ne sont JAMAIS recopiés dans le code : ils
sont lus ici, au démarrage, dans l'extension `x-required-roles`. Changer un
droit = changer le contrat.

Le démarrage échoue si le contrat et les routes servies divergent (opération
inconnue, route non déclarée) : mieux vaut un conteneur qui refuse de démarrer
qu'une route servie sans droit déclaré.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

import yaml

CONTRACT_PATH = Path(os.environ.get("CONTRACT_PATH", "/app/contracts/dashboard.v1.yaml"))
# Les cinq rôles du projet. Un rôle inconnu dans le contrat est une faute de
# frappe qui ouvrirait une route à personne (ou, pire, passerait inaperçue).
ROLES = ("admin", "catalog_manager", "analyst", "logistics", "service_account")
METHODS = ("get", "put", "post", "delete", "patch")


@dataclass(frozen=True)
class Operation:
    operation_id: str
    method: str
    path: str
    required_roles: tuple[str, ...]

    @property
    def is_public(self) -> bool:
        return not self.required_roles


def load_operations(path: Path = CONTRACT_PATH) -> dict[str, Operation]:
    """Renvoie les opérations du contrat, indexées par `operationId`."""
    document = yaml.safe_load(path.read_text(encoding="utf-8"))
    operations: dict[str, Operation] = {}

    for route, item in (document.get("paths") or {}).items():
        for method in METHODS:
            spec = item.get(method)
            if not spec:
                continue
            operation_id = spec.get("operationId")
            if not operation_id:
                raise RuntimeError(f"{method.upper()} {route} : operationId manquant dans le contrat.")
            if operation_id in operations:
                raise RuntimeError(f"operationId « {operation_id} » déclaré deux fois dans le contrat.")

            roles = spec.get("x-required-roles")
            if not isinstance(roles, list):
                raise RuntimeError(f"{operation_id} : x-required-roles manquant ou non tableau.")
            inconnus = [r for r in roles if r not in ROLES]
            if inconnus:
                raise RuntimeError(f"{operation_id} : rôle(s) inconnu(s) {', '.join(inconnus)}.")
            # Une opération publique doit l'être explicitement : `security: []`.
            # Sans cette règle, un oubli de `x-required-roles` ouvrirait la route.
            if not roles and spec.get("security") != []:
                raise RuntimeError(
                    f"{operation_id} : opération publique (x-required-roles: []) "
                    "sans « security: [] » explicite."
                )
            if roles and spec.get("security") == []:
                raise RuntimeError(f"{operation_id} : « security: [] » alors que des rôles sont exigés.")

            operations[operation_id] = Operation(operation_id, method.upper(), route, tuple(roles))

    if not operations:
        raise RuntimeError(f"{path} ne déclare aucune opération.")
    return operations
