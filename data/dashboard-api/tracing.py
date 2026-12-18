"""Traces OpenTelemetry du BFF (volet 3, ADR-007).

Le dashboard est le **début** du chemin d'une requête : navigateur → gateway →
`dashboard-api` → MinIO. Sans trace ici, une lenteur d'écran se résume à « c'est
lent quelque part ». Avec, on voit laquelle des lectures d'objet a duré.

Le service parle OTLP/HTTP au collecteur, comme les cinq services Node : même
protocole, même destination, mêmes noms de service dans Grafana. Si
`OTEL_ENABLED` est faux ou que le point d'entrée manque, rien n'est installé et
l'API démarre exactement comme avant — on ne veut pas qu'une brique
d'observabilité empêche de servir un écran.
"""
from __future__ import annotations

import logging
import os

log = logging.getLogger("dashboard-api")


def _actif() -> bool:
    return os.environ.get("OTEL_ENABLED", "false").lower() in {"1", "true", "oui", "yes"}


def installer(app) -> None:
    """Instrumente l'application FastAPI, si les traces sont demandées."""
    point_entree = os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT", "")
    if not _actif() or not point_entree:
        log.debug("Traces OpenTelemetry désactivées (OTEL_ENABLED / endpoint absent)")
        return

    try:
        from opentelemetry import trace
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
        from opentelemetry.instrumentation.urllib3 import URLLib3Instrumentor
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor
    except ImportError:  # pragma: no cover - dépendances absentes en développement
        log.warning("Paquets OpenTelemetry absents : traces non activées")
        return

    fournisseur = TracerProvider(
        resource=Resource.create({"service.name": os.environ.get("SERVICE_NAME", "dashboard-api")})
    )
    fournisseur.add_span_processor(
        BatchSpanProcessor(OTLPSpanExporter(endpoint=f"{point_entree}/v1/traces"))
    )
    trace.set_tracer_provider(fournisseur)

    # `/metrics` et `/health` sont interrogés toutes les 10 à 15 secondes par
    # Prometheus et par Docker : les tracer noierait les vraies requêtes.
    FastAPIInstrumentor.instrument_app(app, excluded_urls="/metrics,/health,/ready")
    # Le client MinIO passe par urllib3 : chaque lecture d'objet devient un span
    # fils, et c'est tout l'intérêt — on voit SI le temps part dans le lac.
    URLLib3Instrumentor().instrument()

    log.info("Traces OpenTelemetry activées vers %s", point_entree)
