"""Journal des refus 401 / 403 dans `ops.app_logs`.

Consigne du projet : chaque refus est tracé en base (date, utilisateur, action),
pas seulement sur la sortie standard. Le rôle PostgreSQL `svc_dashboard` n'a
QUE le droit d'insérer dans cette table : ce service ne lit aucune donnée
métier en SQL, ses chiffres viennent du Lakehouse.

Un journal indisponible ne doit jamais faire échouer la requête en cours : les
erreurs d'écriture sont logées et avalées.
"""
from __future__ import annotations

import json
import logging
import os

import psycopg

log = logging.getLogger("dashboard-api.applog")

SERVICE = "dashboard-api"
SQL = """
  INSERT INTO ops.app_logs
    (service, level, event, message, user_sub, user_roles,
     http_method, http_path, status_code, attributes)
  VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
"""


def _dsn() -> str | None:
    mot_de_passe = os.environ.get("PG_SVC_DASHBOARD_PASSWORD")
    if not mot_de_passe:
        return None
    return psycopg.conninfo.make_conninfo(
        host=os.environ.get("POSTGRES_HOST", "postgres"),
        port=os.environ.get("POSTGRES_PORT", "5432"),
        dbname=os.environ.get("POSTGRES_DB", "market"),
        user="svc_dashboard",
        password=mot_de_passe,
        connect_timeout=3,
        application_name=SERVICE,
    )


DSN = _dsn()


def write_denial(
    *,
    status: int,
    message: str,
    method: str,
    path: str,
    user_sub: str | None,
    user_roles: tuple[str, ...] | None,
    required_roles: tuple[str, ...] | None,
) -> None:
    if DSN is None:
        log.warning("PG_SVC_DASHBOARD_PASSWORD absent : refus %s non journalisé en base.", status)
        return
    # Pas de clé vide : un 401 est décidé avant de savoir quels rôles la route
    # exige, écrire « requiredRoles: [] » laisserait croire qu'elle est publique.
    attributs = {"requiredRoles": list(required_roles)} if required_roles else {}
    try:
        # Connexion courte : quelques refus par heure, aucun intérêt à garder un
        # pool ouvert pour cela.
        with psycopg.connect(DSN, autocommit=True) as conn:
            conn.execute(
                SQL,
                (
                    SERVICE,
                    "WARN",
                    "access_denied",
                    message,
                    (user_sub or None),
                    list(user_roles) if user_roles else None,
                    method[:7],
                    path[:200],
                    status,
                    json.dumps(attributs),
                ),
            )
    except Exception as err:  # noqa: BLE001
        log.error("Écriture dans ops.app_logs impossible (ignorée) : %s", err)
