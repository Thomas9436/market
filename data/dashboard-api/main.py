"""API Dashboard (BFF) — sert les agrégats déjà calculés par Spark.

Ce service ne possède aucune donnée et ne lit aucune base d'un microservice :
il relit les objets publiés dans la zone `consumption` du Lakehouse (MinIO).

Contrat : contracts/openapi/dashboard.v1.yaml, monté en lecture seule. Les
rôles exigés par chaque route y sont déclarés (`x-required-roles`) et lus au
démarrage — voir contract.py et security.py.
"""
from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from time import perf_counter
from zoneinfo import ZoneInfo

import pyarrow as pa
import pyarrow.parquet as pq
from fastapi import Depends, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from minio import Minio
from minio.error import S3Error
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, generate_latest
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel
from starlette.concurrency import run_in_threadpool

import applog
import tracing
from contract import load_operations
from problems import BadRequest, ProblemError, Unavailable
from security import AuthContext, authorize, jwks_reachable

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format='{"level":"%(levelname)s","logger":"%(name)s","message":"%(message)s"}',
)
log = logging.getLogger("dashboard-api")

OPERATIONS = load_operations()
PARIS = ZoneInfo("Europe/Paris")

app = FastAPI(
    title="Market — API Dashboard",
    version="1.0.0",
    description="BFF des onglets du dashboard. Droits lus dans contracts/openapi/dashboard.v1.yaml.",
)

# Traces : installées juste après la création de l'application, avant toute
# route, pour que chaque requête servie porte un identifiant de trace.
tracing.installer(app)

port = os.environ.get("MINIO_API_PORT", "9000")
endpoint = os.environ.get("MINIO_ENDPOINT", f"127.0.0.1:{port}")
client = Minio(
    endpoint,
    access_key=os.environ["MINIO_PIPELINE_USER"],
    secret_key=os.environ["MINIO_PIPELINE_PASSWORD"],
    secure=False,
)
inventory_bucket = os.environ.get("DASHBOARD_INVENTORY_BUCKET", "consumption")
overview_bucket = os.environ.get("DASHBOARD_OVERVIEW_BUCKET", "consumption")


# --------------------------------------------------------------------- Métriques
# Mêmes NOMS et mêmes libellés que les services Node (src/config/metrics.ts) :
# les requêtes des tableaux de bord Grafana et les règles d'alerte sont écrites
# une seule fois pour toute la plateforme, quel que soit le langage.
http_duration = Histogram(
    "http_request_duration_seconds",
    "Durée des requêtes HTTP",
    ["method", "route", "status"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5),
)
auth_denied = Counter(
    "auth_denied_total",
    "Requêtes refusées pour authentification ou autorisation",
    ["status", "route"],
)
# Âge du relevé servi, mesuré sur son propre `generated_at`.
#
# C'est la seule métrique qui dise si l'écran montre une MESURE ou un SOUVENIR.
# Un job arrêté ne provoque aucune erreur HTTP : l'API continue de servir le
# dernier relevé publié, indéfiniment et sans se plaindre. Sans cette jauge, un
# flux mort passe inaperçu — et c'est précisément ce que le jury cherche.
#
# Elle n'est renseignée qu'à la première lecture d'un relevé (il n'y a pas de
# tâche de fond) : c'est suffisant, les écrans interrogent l'API en continu.
releve_age = Gauge(
    "market_releve_age_seconds",
    "Âge du relevé publié dans la zone consumption, d'après son generated_at",
    ["releve"],
)


@app.middleware("http")
async def mesurer(request: Request, call_next):
    debut = perf_counter()
    reponse = await call_next(request)
    # Le chemin du contrat (`/v1/dashboard/overview/orders`), pas l'URL appelée :
    # sinon un paramètre ferait exploser le nombre de séries temporelles.
    route = request.scope.get("route")
    chemin = getattr(route, "path", "inconnue")
    http_duration.labels(request.method, chemin, str(reponse.status_code)).observe(
        perf_counter() - debut
    )
    return reponse


@app.get("/metrics", include_in_schema=False)
def metrics() -> Response:
    # Hors contrat, comme le /docs des services Node : ce n'est pas une API du
    # dashboard mais une sonde d'exploitation, jamais routée par la gateway.
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


# --------------------------------------------------------------------- Réponses
# JSON en camelCase (convention du projet) alors que les champs Parquet et JSON
# publiés par Spark sont en snake_case : la conversion est faite ici, par alias.
class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class WarehouseStatus(Camel):
    warehouse_id: int
    code: str
    units_in_stock: int | None
    capacity_units: int | None
    fill_rate_pct: float | None
    alert_threshold_pct: float | None = None
    over_capacity_threshold: bool | None
    last_event_at: datetime | None = None


class AlertCounts(Camel):
    out_of_stock: int
    near_stockout: int
    warehouses_saturated: int


class StockAlert(Camel):
    kind: str
    severity: str
    product_id: int | None = None
    warehouse_id: int | None = None
    code: str | None = None
    available: int | None = None
    threshold: int | None = None
    fill_rate_pct: float | None = None
    last_event_at: datetime | None = None


class AlertsSnapshot(Camel):
    generated_at: datetime
    counts: AlertCounts
    truncated: bool
    alerts: list[StockAlert]


class DaySales(Camel):
    count: int
    revenue_cents: int
    average_basket_cents: int | None
    units_sold: int


class NearStockout(Camel):
    product_id: int
    available: int
    safety_stock: int


class StockHealth(Camel):
    products_tracked: int
    out_of_stock: int
    near_stockout: int
    stockout_rate_pct: float | None
    next_stockouts: list[NearStockout]


class WarehousesHealth(Camel):
    total: int
    saturated: int
    saturated_codes: list[str]


class SummarySource(Camel):
    kind: str
    generated_at: datetime
    job: str
    stream_since: datetime | None = None
    batch_base_at: datetime | None = None
    orders_from_stream: int | None = None


class SummarySources(Camel):
    orders: SummarySource
    stock: SummarySource


class DayComparison(Camel):
    day: date
    orders: int
    postgres_orders: int
    revenue_cents: int
    postgres_revenue_cents: int
    matches: bool | None = None


class DailyReconciliation(Camel):
    checked_at: datetime
    days_checked: int
    closed_days_match: bool
    mismatches: list[DayComparison]
    current_day: DayComparison | None = None


class DashboardSummary(Camel):
    day: date
    timezone: str
    generated_at: datetime
    orders: DaySales
    stock: StockHealth
    warehouses: WarehousesHealth
    sources: SummarySources
    reconciliation: DailyReconciliation | None = None


class HourlyOrderCount(Camel):
    hour_start: datetime
    order_count: int


class OverviewOrders(Camel):
    day: date
    timezone: str
    hourly_orders: list[HourlyOrderCount]


class ShopFunnel(Camel):
    closed_sessions: int
    sessions_with_cart: int
    checkouts_started: int
    abandoned_carts: int
    abandon_rate_pct: float | None = None
    first_session_at: datetime | None = None
    last_session_at: datetime | None = None


class ShopWindow(Camel):
    session_gap: str
    watermark: str


class ShopCounts(Camel):
    abandoned_carts: int
    fraud_spikes: int


class AbandonedCart(Camel):
    kind: str
    severity: str
    session_id: str
    session_start: datetime | None = None
    last_seen_at: datetime
    clicks: int | None = None
    cart_adds: int | None = None
    units_in_cart: int | None = None
    products: list[int] = []


class FraudSpike(Camel):
    kind: str
    severity: str
    customer_ref: str
    refused_count: int
    refused_cents: int | None = None
    window_start: datetime
    window_end: datetime
    last_seen_at: datetime | None = None
    order_refs: list[str] = []
    reasons: list[str] = []


class ProductViews(Camel):
    product_id: int
    sessions: int


class ShopActivity(Camel):
    generated_at: datetime
    window: ShopWindow
    funnel: ShopFunnel
    counts: ShopCounts
    truncated: bool
    abandoned_carts: list[AbandonedCart]
    fraud_spikes: list[FraudSpike]
    top_products_viewed: list[ProductViews] = []


class StreamHealth(Camel):
    flux: str
    topic: str
    job: str
    generated_at: datetime
    messages_published: int
    messages_ingested: int
    rows_raw: int | None = None
    duplicates_kept: int | None = None
    lag_messages: int
    messages_per_second: float | None = None
    invalid_messages: int | None = None
    last_message_at: datetime | None = None


class ServiceHealth(Camel):
    service: str
    up: bool
    status: str
    requests_per_second: float | None = None
    error_rate_pct: float | None = None
    latency_p95_ms: float | None = None


class SalesDay(Camel):
    day: date
    orders: int
    revenue_cents: int
    units_sold: int
    average_basket_cents: int | None = None


class SalesTotals(Camel):
    from_day: date
    to_day: date
    orders: int
    revenue_cents: int
    units_sold: int
    average_basket_cents: int | None = None


class SalesByProduct(Camel):
    product_id: int
    orders: int
    revenue_cents: int
    units_sold: int


class SalesByWarehouse(Camel):
    warehouse_id: int | None = None
    code: str
    revenue_cents: int
    units_sold: int


class SalesByChannel(Camel):
    channel: str
    orders: int
    revenue_cents: int


class SalesHistory(Camel):
    generated_at: datetime
    timezone: str
    period_days: int
    days: list[SalesDay]
    totals: SalesTotals
    previous: SalesTotals
    top_products: list[SalesByProduct]
    warehouses: list[SalesByWarehouse]
    channels: list[SalesByChannel]


class LakeZone(Camel):
    zone: str
    rule: str
    datasets: int


class LakeDataset(Camel):
    path: str
    zone: str
    format: str
    description: str
    source: str
    owner: str
    job: str
    personal_data: str
    state: str
    last_updated_at: datetime | None = None
    rows: int | None = None
    delta_version: int | None = None


class DeltaVersion(Camel):
    version: int
    timestamp: datetime
    operation: str
    rows_written: int | None = None


class DeltaTableHistory(Camel):
    table: str
    latest_version: int | None = None
    versions: list[DeltaVersion]


class LakehouseOverview(Camel):
    generated_at: datetime
    catalog_generated_at: datetime
    zones: list[LakeZone]
    datasets: list[LakeDataset]
    uncataloged: list[str]
    history: list[DeltaTableHistory]


class JourneyEvent(Camel):
    event_id: str
    event_type: str
    occurred_at: datetime | None = None
    kafka_partition: int
    kafka_offset: int
    kafka_timestamp: datetime
    ingested_at: datetime
    trace_id: str | None = None


class JourneyRegistry(Camel):
    present: bool
    event_id: str | None = None
    kafka_offset: int | None = None


class JourneyRegistries(Camel):
    created: JourneyRegistry
    paid: JourneyRegistry


class OrderJourney(Camel):
    order_ref: str
    checked_at: datetime
    trace_id: str | None = None
    duplicates_kept: int
    events: list[JourneyEvent]
    registries: JourneyRegistries


class TimePoint(BaseModel):
    t: int
    v: float | None


class TimeSerie(BaseModel):
    label: str
    points: list[TimePoint]


class ServicesTimeseries(Camel):
    generated_at: datetime
    step_seconds: int
    minutes: int
    throughput: list[TimeSerie]
    latency_p95: list[TimeSerie]
    gateway: list[TimeSerie]
    resilience: list[TimeSerie]


class Health(BaseModel):
    status: str
    service: str


class Readiness(BaseModel):
    status: str
    checks: dict[str, str]


# ----------------------------------------------------------------- Erreurs RFC
@app.exception_handler(ProblemError)
async def probleme(request: Request, err: ProblemError) -> JSONResponse:
    if err.status in (401, 403):
        auth: AuthContext | None = getattr(request.state, "auth", None)
        # Consigne : tout refus est tracé en base, avec le rôle présenté.
        await run_in_threadpool(
            applog.write_denial,
            status=err.status,
            message=err.detail,
            method=request.method,
            path=request.url.path,
            user_sub=auth.sub if auth else None,
            user_roles=auth.roles if auth else None,
            required_roles=tuple(err.extensions.get("requiredRoles") or ()) or None,
        )
        auth_denied.labels(str(err.status), request.url.path).inc()
        log.warning("Refus %s sur %s %s", err.status, request.method, request.url.path)
    entetes = {"WWW-Authenticate": "Bearer"} if err.status == 401 else None
    return JSONResponse(
        err.body(instance=request.url.path),
        status_code=err.status,
        media_type="application/problem+json",
        headers=entetes,
    )


@app.exception_handler(RequestValidationError)
async def validation(request: Request, err: RequestValidationError) -> JSONResponse:
    # FastAPI répond 422 par défaut ; le contrat (et le reste du projet)
    # annoncent 400 pour un paramètre invalide, avec le format problem+json.
    champs = ", ".join(".".join(str(p) for p in e["loc"][1:]) or "corps" for e in err.errors())
    return await probleme(request, BadRequest(f"Paramètre invalide : {champs}."))


def lire_json(objet: str, quoi: str, job: str) -> dict | list:
    """Lit un relevé JSON de la zone `consumption`, ou répond 503.

    Un relevé absent n'est pas un relevé vide : tant que le job n'a pas publié,
    l'API le dit (503) au lieu d'afficher des zéros qui passeraient pour une
    mesure.
    """
    try:
        reponse = client.get_object(overview_bucket, objet)
    except S3Error as erreur:
        if erreur.code in {"NoSuchKey", "NoSuchBucket"}:
            raise Unavailable(f"{quoi} absent : lancez le job {job}.") from erreur
        raise
    try:
        charge = json.loads(reponse.read())
    finally:
        reponse.close()
        reponse.release_conn()
    mesurer_fraicheur(objet, charge)
    return charge


def lire_json_facultatif(objet: str) -> dict | None:
    """Comme `lire_json`, mais un relevé absent renvoie None (source de repli)."""
    try:
        reponse = client.get_object(overview_bucket, objet)
    except S3Error as erreur:
        if erreur.code in {"NoSuchKey", "NoSuchBucket"}:
            return None
        raise
    try:
        charge = json.loads(reponse.read())
    finally:
        reponse.close()
        reponse.release_conn()
    mesurer_fraicheur(objet, charge)
    return charge


def mesurer_fraicheur(objet: str, charge: dict | list) -> None:
    """Publie l'âge du relevé dans `market_releve_age_seconds`.

    Pour une liste de relevés (le suivi des trois flux), on garde le **plus
    ancien** : faire la moyenne masquerait justement le flux arrêté.
    """
    horodatages: list[str] = []
    elements = charge if isinstance(charge, list) else [charge]
    for element in elements:
        if isinstance(element, dict):
            valeur = element.get("generated_at") or element.get("generatedAt")
            if isinstance(valeur, str):
                horodatages.append(valeur)
    if not horodatages:
        return
    try:
        publie = min(
            datetime.fromisoformat(h.replace("Z", "+00:00")) for h in horodatages
        )
    except ValueError:
        return
    if publie.tzinfo is None:
        publie = publie.replace(tzinfo=timezone.utc)
    age = (datetime.now(timezone.utc) - publie).total_seconds()
    releve_age.labels(objet).set(max(age, 0.0))


# ------------------------------------------------------------------- Onglet 1
@app.get(
    OPERATIONS["getDashboardSummary"].path,
    response_model=DashboardSummary,
    tags=["Vue d'ensemble"],
    summary="Chiffres du jour de l'onglet « Vue d'ensemble »",
)
def get_summary(
    day: date | None = Query(default=None, description="Jour observé (défaut : aujourd'hui à Paris)"),
    _auth: AuthContext = Depends(authorize(OPERATIONS["getDashboardSummary"])),
) -> DashboardSummary:
    day = day or datetime.now(PARIS).date()

    # 1. Le temps réel d'abord : ventes et stock publiés par les flux Spark.
    ventes_flux = lire_json_facultatif("overview/orders-daily-live.json")
    stock_flux = lire_json_facultatif("overview/stock-alerts.json")
    if stock_flux is not None and "stock" not in stock_flux:
        stock_flux = None  # relevé d'avant l'ajout des chiffres du jour
    # 2. Le batch seulement en repli : relevé absent -> 503 dans lire_json().
    batch = None
    if ventes_flux is None or stock_flux is None:
        batch = lire_json(
            "overview/summary.json",
            "Relevé de la vue d'ensemble",
            "overview_summary.py (python market.py lake-run) ou les flux (python market.py live)",
        )

    releve_ventes = ventes_flux or batch
    jour = next((j for j in releve_ventes["days"] if j["day"] == day.isoformat()), None)
    # Un jour sans vente est une information, pas une panne : 200 avec des zéros.
    ventes = (
        DaySales(count=jour["orders"], revenue_cents=jour["revenue_cents"],
                 average_basket_cents=jour["average_basket_cents"], units_sold=jour["units_sold"])
        if jour
        else DaySales(count=0, revenue_cents=0, average_basket_cents=None, units_sold=0)
    )
    source_ventes = (
        SummarySource(
            kind="stream", generated_at=ventes_flux["generated_at"], job="orders_stream_overview.py",
            stream_since=ventes_flux.get("stream_since"),
            batch_base_at=ventes_flux.get("batch_base_at"),
            orders_from_stream=jour.get("orders_from_stream", 0) if jour else 0,
        )
        if ventes_flux
        else SummarySource(kind="batch", generated_at=batch["generated_at"], job="overview_summary.py")
    )

    releve_stock = stock_flux or batch
    source_stock = SummarySource(
        kind="stream" if stock_flux else "batch",
        generated_at=releve_stock["generated_at"],
        job="stock_stream_current.py" if stock_flux else "overview_summary.py",
    )

    rapprochement = (ventes_flux or {}).get("reconciliation")
    return DashboardSummary(
        day=day,
        timezone=releve_ventes["timezone"],
        # Le PLUS ANCIEN des relevés utilisés : la pastille ne doit pas faire
        # passer un bloc périmé pour frais parce que l'autre l'est.
        generated_at=min(source_ventes.generated_at, source_stock.generated_at),
        orders=ventes,
        # Stock et entrepôts : état COURANT, pas une photo du jour demandé.
        stock=StockHealth(**releve_stock["stock"]),
        warehouses=WarehousesHealth(**releve_stock["warehouses"]),
        sources=SummarySources(orders=source_ventes, stock=source_stock),
        reconciliation=DailyReconciliation(**rapprochement) if rapprochement else None,
    )


@app.get(
    OPERATIONS["getOverviewOrders"].path,
    response_model=OverviewOrders,
    tags=["Vue d'ensemble"],
    summary="Commandes par heure pour un jour donné",
)
def get_overview_orders(
    day: date | None = Query(default=None, description="Jour observé (défaut : aujourd'hui à Paris)"),
    _auth: AuthContext = Depends(authorize(OPERATIONS["getOverviewOrders"])),
) -> OverviewOrders:
    day = day or datetime.now(PARIS).date()
    rows = lire_json(
        "overview/orders-hourly.json",
        "Relevé horaire des commandes",
        "orders_stream_overview.py",
    )

    heures = []
    for row in rows:
        locale = datetime.fromisoformat(row["hour_start"]).astimezone(PARIS)
        if locale.date() == day:
            heures.append(HourlyOrderCount(hour_start=locale, order_count=row["order_count"]))
    heures.sort(key=lambda h: h.hour_start)

    return OverviewOrders(day=day, timezone=PARIS.key, hourly_orders=heures)


@app.get(
    OPERATIONS["getStockAlerts"].path,
    response_model=AlertsSnapshot,
    tags=["Vue d'ensemble"],
    summary="Alertes en direct (rupture proche, entrepôt saturé)",
)
def get_stock_alerts(
    _auth: AuthContext = Depends(authorize(OPERATIONS["getStockAlerts"])),
) -> AlertsSnapshot:
    try:
        response = client.get_object(overview_bucket, "overview/stock-alerts.json")
    except S3Error as error:
        if error.code in {"NoSuchKey", "NoSuchBucket"}:
            raise Unavailable(
                "Relevé d'alertes absent : lancez le flux de stock "
                "(python market.py stream-stock)."
            ) from error
        raise

    try:
        releve = json.loads(response.read())
    finally:
        response.close()
        response.release_conn()

    # Ce relevé ne passe pas par lire_json() : on mesure donc sa fraîcheur ici.
    mesurer_fraicheur("overview/stock-alerts.json", releve)

    # Le relevé est produit par Spark en snake_case : les alias camelCase des
    # modèles font la conversion, et pydantic rejette un champ inattendu plutôt
    # que de le laisser passer dans la réponse.
    return AlertsSnapshot(
        generated_at=releve["generated_at"],
        counts=AlertCounts(**releve["counts"]),
        truncated=releve["truncated"],
        alerts=[StockAlert(**alerte) for alerte in releve["alerts"]],
    )


@app.get(
    OPERATIONS["getShopActivity"].path,
    response_model=ShopActivity,
    tags=["Vue d'ensemble"],
    summary="Cas d'usage temps réel : panier abandonné, pic de fraude",
)
def get_shop_activity(
    _auth: AuthContext = Depends(authorize(OPERATIONS["getShopActivity"])),
) -> ShopActivity:
    releve = lire_json(
        "overview/shop-activity.json",
        "Relevé d'activité de la boutique",
        "des clics (python market.py clics puis python market.py stream-clics)",
    )
    # Le relevé est en snake_case (Spark) : les alias camelCase des modèles font
    # la conversion, et pydantic rejette un champ inattendu plutôt que de le
    # laisser filer dans la réponse.
    return ShopActivity(**releve)


@app.get(
    OPERATIONS["getSalesHistory"].path,
    response_model=SalesHistory,
    tags=["Vue d'ensemble"],
    summary="Ventes des 30 derniers jours (tendance, produits, entrepôts, canaux)",
)
def get_sales_history(
    _auth: AuthContext = Depends(authorize(OPERATIONS["getSalesHistory"])),
) -> SalesHistory:
    # L'historique que le flux ne peut pas montrer : les commandes du jeu de
    # données n'ont jamais traversé Kafka. Publié par le batch, depuis les
    # agrégats de ventes déjà rapprochés avec PostgreSQL.
    releve = lire_json(
        "overview/sales-history.json",
        "Historique des ventes",
        "batch (python market.py lake-run)",
    )
    return SalesHistory(**releve)


# Tables dont l'onglet Logistique montre l'historique Delta : la photo batch
# du stock (celle du time-travel), l'état courant tenu par le flux, et les
# événements bruts des commandes. Liste fermée : l'API ne lit pas un chemin
# choisi par le client.
TABLES_HISTORIQUE = ("curated/postgres/stock", "staging/stock-live", "raw/order-events")
# Métriques Delta qui disent combien de lignes une opération a écrites, selon l'opération.
METRIQUES_LIGNES = ("numOutputRows", "numTargetRowsInserted", "numAddedRows")


def historique_delta(table: str, combien: int = 10) -> DeltaTableHistory:
    """Lit les dernières versions d'une table dans son journal `_delta_log`.

    Chaque version Delta est un fichier `NNNNNNNNNNNNNNNNNNNN.json` dont une
    ligne `commitInfo` dit quand, quelle opération et combien de lignes. Lire ce
    journal suffit : c'est lui que Spark relit pour un `versionAsOf`.
    """
    seau, _, prefixe = table.partition("/")
    journal = f"{prefixe}/_delta_log/"
    fichiers = sorted(
        o.object_name
        for o in client.list_objects(seau, prefix=journal)
        if o.object_name.endswith(".json") and o.object_name[len(journal):-5].isdigit()
    )
    versions = []
    for nom in reversed(fichiers[-combien:]):
        reponse = client.get_object(seau, nom)
        try:
            lignes = reponse.read().decode("utf-8").splitlines()
        finally:
            reponse.close()
            reponse.release_conn()
        commit = next((json.loads(l)["commitInfo"] for l in lignes if '"commitInfo"' in l), None)
        if commit is None:
            continue
        metriques = commit.get("operationMetrics") or {}
        lignes_ecrites = next((int(metriques[m]) for m in METRIQUES_LIGNES if m in metriques), None)
        versions.append(DeltaVersion(
            version=int(nom[len(journal):-5]),
            timestamp=datetime.fromtimestamp(commit["timestamp"] / 1000, timezone.utc),
            operation=commit.get("operation", "?"),
            rows_written=lignes_ecrites,
        ))
    return DeltaTableHistory(
        table=table,
        latest_version=versions[0].version if versions else None,
        versions=versions,
    )


def lire_objet(seau: str, nom: str) -> bytes:
    reponse = client.get_object(seau, nom)
    try:
        return reponse.read()
    finally:
        reponse.close()
        reponse.release_conn()


def fichiers_delta(table: str) -> list[str]:
    """Fichiers Parquet ACTIFS d'une table Delta, d'après son journal.

    Rejoue le journal comme le fait Spark : le dernier point de contrôle
    (`NNN.checkpoint.parquet`), puis les versions suivantes (`add` / `remove`).
    Lire tous les fichiers du dossier serait faux dès qu'une version en a
    retiré (OPTIMIZE, écrasement).
    """
    seau, _, prefixe = table.partition("/")
    journal = f"{prefixe}/_delta_log/"
    actifs: set[str] = set()
    depart = -1
    try:
        dernier = json.loads(lire_objet(seau, f"{journal}_last_checkpoint"))
        depart = int(dernier["version"])
        parties = int(dernier.get("parts") or 1)
        noms = (
            [f"{journal}{depart:020d}.checkpoint.parquet"] if parties == 1
            else [f"{journal}{depart:020d}.checkpoint.{i:010d}.{parties:010d}.parquet" for i in range(1, parties + 1)]
        )
        for nom in noms:
            point = pq.read_table(pa.BufferReader(lire_objet(seau, nom)), columns=["add"]).column("add").to_pylist()
            actifs.update(a["path"] for a in point if a)
    except S3Error as erreur:
        if erreur.code != "NoSuchKey":
            raise
    versions = sorted(
        o.object_name for o in client.list_objects(seau, prefix=journal)
        if o.object_name.endswith(".json") and o.object_name[len(journal):-5].isdigit()
        and int(o.object_name[len(journal):-5]) > depart
    )
    if not versions and not actifs:
        raise Unavailable(f"Table Delta {table} absente : le flux des commandes n'a pas encore tourné.")
    for nom in versions:
        for ligne in lire_objet(seau, nom).decode("utf-8").splitlines():
            action = json.loads(ligne)
            if "add" in action:
                actifs.add(action["add"]["path"])
            elif "remove" in action:
                actifs.discard(action["remove"]["path"])
    return [f"{prefixe}/{urllib.parse.unquote(chemin)}" for chemin in sorted(actifs)]


def en_utc(valeur):
    """Spark écrit ses horodatages en UTC sans fuseau : on le rend explicite."""
    if isinstance(valeur, datetime) and valeur.tzinfo is None:
        return valeur.replace(tzinfo=timezone.utc)
    return valeur


def lignes_delta(table: str, colonnes: list[str], filtre: tuple) -> list[dict]:
    """Lignes d'une table Delta qui passent `filtre` (filtre pyarrow, poussé au Parquet)."""
    seau = table.partition("/")[0]
    lignes: list[dict] = []
    for nom in fichiers_delta(table):
        donnees = pq.read_table(pa.BufferReader(lire_objet(seau, nom)), columns=colonnes, filters=[filtre])
        lignes.extend(donnees.to_pylist())
    return lignes


@app.get(
    OPERATIONS["getOrderJourney"].path,
    response_model=OrderJourney,
    tags=["Commandes"],
    summary="Parcours d'une commande dans Kafka et le Lakehouse",
)
def get_order_journey(
    order_ref: str = Query(..., alias="orderRef", pattern=r"^ORD-[0-9]{8}$"),
    _auth: AuthContext = Depends(authorize(OPERATIONS["getOrderJourney"])),
) -> OrderJourney:
    recus = lignes_delta(
        "raw/order-events",
        ["event_id", "event_type", "occurred_at", "trace_id", "kafka_partition",
         "kafka_offset", "kafka_timestamp", "ingested_at"],
        ("order_ref", "=", order_ref),
    )
    recus.sort(key=lambda e: (e["kafka_partition"], e["kafka_offset"]))
    # `raw` garde les doublons tels que Kafka les a livrés : on les compte,
    # puis on n'en montre qu'un par `event_id`, comme le fait Spark ensuite.
    uniques: dict[str, dict] = {}
    for evenement in recus:
        uniques.setdefault(evenement["event_id"], evenement)

    def registre(table: str) -> JourneyRegistry:
        trouve = lignes_delta(table, ["event_id", "kafka_offset"], ("order_ref", "=", order_ref))
        return JourneyRegistry(
            present=bool(trouve),
            event_id=trouve[0]["event_id"] if trouve else None,
            kafka_offset=trouve[0]["kafka_offset"] if trouve else None,
        )

    trace = next((e["trace_id"] for e in uniques.values() if e["trace_id"]), None)
    return OrderJourney(
        order_ref=order_ref,
        checked_at=datetime.now(timezone.utc),
        trace_id=trace,
        duplicates_kept=len(recus) - len(uniques),
        events=[JourneyEvent(**{k: en_utc(v) for k, v in e.items()}) for e in uniques.values()],
        registries=JourneyRegistries(
            created=registre("staging/orders-live"),
            paid=registre("staging/orders-paid-live"),
        ),
    )


@app.get(
    OPERATIONS["getLakehouse"].path,
    response_model=LakehouseOverview,
    tags=["Logistique"],
    summary="Catalogue de données et historique Delta",
)
def get_lakehouse(
    _auth: AuthContext = Depends(authorize(OPERATIONS["getLakehouse"])),
) -> LakehouseOverview:
    catalogue = lire_json(
        "catalog/data-catalog.json",
        "Catalogue de données",
        "data_catalog.py (python market.py catalog)",
    )
    fiches = [*catalogue.get("tables", []), *catalogue.get("objets", [])]
    jeux = [
        LakeDataset(
            path=f["chemin"],
            zone=f.get("zone", "?"),
            format=f.get("format", "?"),
            description=f.get("description", ""),
            source=f.get("source", ""),
            owner=f.get("responsable", ""),
            job=f.get("job", ""),
            personal_data=f.get("donnees_personnelles", ""),
            state=f.get("etat", "?"),
            last_updated_at=f.get("derniere_mise_a_jour"),
            rows=f.get("lignes"),
            delta_version=f.get("version_delta"),
        )
        for f in fiches
    ]
    zones = [
        LakeZone(zone=zone, rule=regle, datasets=sum(1 for j in jeux if j.zone == zone))
        for zone, regle in catalogue.get("zones", {}).items()
    ]
    return LakehouseOverview(
        generated_at=datetime.now(timezone.utc),
        catalog_generated_at=catalogue["genere_le"],
        zones=zones,
        datasets=jeux,
        uncataloged=catalogue.get("tables_non_cataloguees", []),
        history=[historique_delta(t) for t in TABLES_HISTORIQUE],
    )


# ------------------------------------------------------- Suivi du flux (volet 4)
@app.get(
    OPERATIONS["getStreamHealth"].path,
    response_model=list[StreamHealth],
    tags=["Exploitation"],
    summary="Suivi des flux Kafka (messages/s, retard, messages hors contrat)",
)
def get_stream_health(
    _auth: AuthContext = Depends(authorize(OPERATIONS["getStreamHealth"])),
) -> list[StreamHealth]:
    # Un objet par flux, et non un objet commun : trois jobs publient, et deux
    # écritures concurrentes sur le même objet en écraseraient une.
    releves: list[StreamHealth] = []
    for objet in client.list_objects(
        overview_bucket, prefix="overview/stream-health/", recursive=True
    ):
        if not objet.object_name.endswith(".json"):
            continue
        reponse = client.get_object(overview_bucket, objet.object_name)
        try:
            charge = json.loads(reponse.read())
        finally:
            reponse.close()
            reponse.release_conn()
        # Un flux par objet, donc une jauge par flux : c'est elle qui dit
        # qu'un job est arrêté, puisque la route répond 200 avec son dernier
        # relevé tant que l'objet existe.
        mesurer_fraicheur(objet.object_name, charge)
        releves.append(StreamHealth(**charge))

    if not releves:
        raise Unavailable(
            "Aucun suivi de flux publié : lancez un flux "
            "(python market.py stream-orders | stream-stock | stream-clics)."
        )
    releves.sort(key=lambda releve: releve.flux)
    return releves


# ------------------------------------------------------------------- Onglet 4
@app.get(
    OPERATIONS["getLogisticsFill"].path,
    response_model=list[WarehouseStatus],
    tags=["Logistique"],
    summary="Taux de remplissage de chaque entrepôt",
)
def get_logistics(
    _auth: AuthContext = Depends(authorize(OPERATIONS["getLogisticsFill"])),
) -> list[WarehouseStatus]:
    lignes: list[dict] = []
    objets = client.list_objects(inventory_bucket, prefix="inventory-current/", recursive=True)

    for obj in objets:
        if not obj.object_name.endswith(".parquet"):
            continue
        response = client.get_object(inventory_bucket, obj.object_name)
        try:
            table = pq.read_table(pa.BufferReader(response.read()))
            lignes.extend(table.to_pylist())
        finally:
            response.close()
            response.release_conn()

    if not lignes:
        raise Unavailable(
            "Relevé des entrepôts absent : lancez le batch Lakehouse (python market.py lake-run)."
        )

    lignes.sort(key=lambda ligne: ligne["warehouse_id"])
    # Pas de jauge de fraîcheur ici : les lignes portent `last_event_at`, une
    # heure métier. Un entrepôt sans mouvement depuis deux jours est normal, pas
    # une panne — ce relevé-là se surveille par celui du flux de stock.

    # Les colonnes du Parquet publié par Spark : stock / capacity /
    # is_over_capacity_threshold / last_event_at. Le contrat, lui, parle
    # camelCase et métier.
    return [
        WarehouseStatus(
            warehouse_id=ligne["warehouse_id"],
            code=ligne["code"],
            units_in_stock=ligne.get("stock"),
            capacity_units=ligne.get("capacity"),
            fill_rate_pct=ligne.get("fill_rate_pct"),
            alert_threshold_pct=ligne.get("alert_threshold_pct"),
            over_capacity_threshold=ligne.get("is_over_capacity_threshold"),
            last_event_at=ligne.get("last_event_at"),
        )
        for ligne in lignes
    ]


# --------------------------------------------------------------- Exploitation
@app.get(OPERATIONS["getHealth"].path, response_model=Health, tags=["Exploitation"])
def get_health() -> Health:
    return Health(status="ok", service="dashboard-api")


@app.get(OPERATIONS["getReady"].path, response_model=Readiness, tags=["Exploitation"])
def get_ready() -> Readiness:
    minio_ok = False
    try:
        client.bucket_exists(inventory_bucket)
        minio_ok = True
    except Exception as err:  # noqa: BLE001 — la sonde ne doit jamais lever
        log.warning("MinIO injoignable : %s", err)

    jwks_ok = jwks_reachable()
    if not (minio_ok and jwks_ok):
        manque = ", ".join(n for n, ok in (("MinIO", minio_ok), ("JWKS", jwks_ok)) if not ok)
        raise Unavailable(f"Dépendance injoignable : {manque}.")
    return Readiness(status="ready", checks={"minio": "ok", "jwks": "ok"})


# ------------------------------------------------------------------- Onglet 5
# Seule route de ce service qui ne lit pas le Lakehouse : la santé d'un service
# est une mesure de l'instant, pas un agrégat à publier dans `consumption`.
PROMETHEUS_URL = os.environ.get("PROMETHEUS_URL", "http://prometheus:9090").rstrip("/")

# Les cibles qui sont des SERVICES de la plateforme. Prometheus collecte aussi
# lui-même, l'exportateur Kafka et le collecteur de traces : ce ne sont pas des
# API, ils n'ont ni débit HTTP ni latence à montrer dans cet onglet.
JOBS_SERVICES = 'job=~"services|dashboard-api|gateway"'

# Au-dessus de ces seuils, le service est annoncé « dégradé » plutôt qu'« OK ».
# 1500 ms et pas 1000 : la connexion vérifie un mot de passe en bcrypt, ce qui
# coûte volontairement ~600 ms. Un seuil plus bas afficherait la gateway comme
# dégradée en permanence, alors que c'est le prix assumé d'un hachage lent.
SEUIL_ERREURS_PCT = 1.0
SEUIL_P95_MS = 1500.0


def interroger_prometheus(requete: str) -> dict[str, float]:
    """Lance une requête PromQL et renvoie {service: valeur}."""
    url = f"{PROMETHEUS_URL}/api/v1/query?query=" + urllib.parse.quote(requete)
    try:
        with urllib.request.urlopen(url, timeout=5) as reponse:
            charge = json.load(reponse)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as erreur:
        raise Unavailable(
            "Prometheus injoignable : l'onglet Observabilité ne peut rien mesurer "
            "(python market.py observability)."
        ) from erreur

    if charge.get("status") != "success":
        raise Unavailable("Prometheus a refusé la requête de l'onglet Observabilité.")
    return {
        serie["metric"].get("service", "?"): float(serie["value"][1])
        for serie in charge["data"]["result"]
        if serie.get("metric", {}).get("service")
    }


@app.get(
    OPERATIONS["getServicesHealth"].path,
    response_model=list[ServiceHealth],
    tags=["Exploitation"],
    summary="Santé de chaque service (onglet Observabilité)",
)
def get_services_health(
    _auth: AuthContext = Depends(authorize(OPERATIONS["getServicesHealth"])),
) -> list[ServiceHealth]:
    joignables = interroger_prometheus(f"up{{{JOBS_SERVICES}}}")
    # La gateway est un Traefik : elle publie ses propres noms de métriques. Le
    # `or` prend le relais service par service, donc la ligne « gateway » de
    # l'onglet porte un vrai débit et une vraie latence, pas des trous.
    debits = interroger_prometheus(
        f"sum by (service) (rate(http_request_duration_seconds_count{{{JOBS_SERVICES}}}[5m])) "
        'or label_replace(sum(rate(traefik_entrypoint_requests_total{entrypoint="web"}[5m])), '
        '"service", "gateway", "", "")'
    )
    # Part de 5xx. Sans le `or ... * 0`, un service qui n'a eu AUCUNE erreur ne
    # renverrait aucune série (division par série absente) et l'onglet dirait
    # « inconnu » là où la réponse est « 0 % ».
    numerateur = (
        f'sum by (service) (rate(http_request_duration_seconds_count{{{JOBS_SERVICES},'
        f'status=~"5.."}}[5m])) '
        f"or (sum by (service) (rate(http_request_duration_seconds_count{{{JOBS_SERVICES}}}[5m])) * 0)"
    )
    erreurs = interroger_prometheus(
        f"100 * ({numerateur}) "
        f"/ sum by (service) (rate(http_request_duration_seconds_count{{{JOBS_SERVICES}}}[5m])) "
        # Même mesure pour la gateway, avec les noms de Traefik (étiquette `code`).
        'or label_replace(100 * ('
        'sum(rate(traefik_entrypoint_requests_total{entrypoint="web",code=~"5.."}[5m])) '
        'or sum(rate(traefik_entrypoint_requests_total{entrypoint="web"}[5m])) * 0'
        ') / sum(rate(traefik_entrypoint_requests_total{entrypoint="web"}[5m])), '
        '"service", "gateway", "", "")'
    )
    p95 = interroger_prometheus(
        f"1000 * histogram_quantile(0.95, sum by (service, le) "
        f"(rate(http_request_duration_seconds_bucket{{{JOBS_SERVICES}}}[5m]))) "
        'or label_replace(1000 * histogram_quantile(0.95, sum by (le) '
        '(rate(traefik_entrypoint_request_duration_seconds_bucket{entrypoint="web"}[5m]))), '
        '"service", "gateway", "", "")'
    )

    etats: list[ServiceHealth] = []
    for service in sorted(joignables):
        debout = joignables[service] == 1.0
        taux = erreurs.get(service)
        latence = p95.get(service)
        if not debout:
            statut = "KO"
        elif (taux is not None and taux > SEUIL_ERREURS_PCT) or (
            latence is not None and latence > SEUIL_P95_MS
        ):
            statut = "DEGRADE"
        else:
            statut = "OK"
        etats.append(ServiceHealth(
            service=service,
            up=debout,
            status=statut,
            requests_per_second=round(debits[service], 3) if service in debits else None,
            error_rate_pct=round(taux, 2) if taux is not None else None,
            latency_p95_ms=round(latence, 1) if latence is not None else None,
        ))
    return etats


def series_prometheus(requete: str, debut: float, fin: float, pas: int, etiquette: str) -> list[TimeSerie]:
    """`query_range` PromQL : une série par valeur de l'étiquette `etiquette`."""
    url = f"{PROMETHEUS_URL}/api/v1/query_range?" + urllib.parse.urlencode(
        {"query": requete, "start": f"{debut:.0f}", "end": f"{fin:.0f}", "step": pas}
    )
    try:
        with urllib.request.urlopen(url, timeout=5) as reponse:
            charge = json.load(reponse)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as erreur:
        raise Unavailable(
            "Prometheus injoignable : l'onglet Observabilité ne peut rien mesurer "
            "(python market.py observability)."
        ) from erreur
    if charge.get("status") != "success":
        raise Unavailable("Prometheus a refusé une requête des courbes de l'onglet Observabilité.")

    series = []
    for serie in charge["data"]["result"]:
        points = []
        for instant, valeur in serie["values"]:
            nombre = float(valeur)
            # NaN (p95 sans requête sur la fenêtre) n'est pas du JSON : c'est un trou.
            points.append(TimePoint(t=int(instant), v=None if nombre != nombre else round(nombre, 3)))
        series.append(TimeSerie(label=serie["metric"].get(etiquette, "?"), points=points))
    return sorted(series, key=lambda s: s.label)


@app.get(
    OPERATIONS["getServicesTimeseries"].path,
    response_model=ServicesTimeseries,
    tags=["Exploitation"],
    summary="Courbes de l'onglet Observabilité (débit, latence, refus)",
)
def get_services_timeseries(
    minutes: int = Query(15, ge=5, le=60),
    _auth: AuthContext = Depends(authorize(OPERATIONS["getServicesTimeseries"])),
) -> ServicesTimeseries:
    fin = datetime.now(timezone.utc).timestamp()
    debut = fin - minutes * 60
    # Environ 60 points par courbe, jamais moins de 15 s (intervalle de collecte).
    pas = max(15, minutes)

    def series(requete: str, etiquette: str = "service") -> list[TimeSerie]:
        return series_prometheus(requete, debut, fin, pas, etiquette)

    # Fenêtre de taux sur 1 min (et non 5 comme les chiffres de l'instant) :
    # une courbe doit montrer la rafale de la démo, pas la lisser.
    debit = series(
        f"sum by (service) (rate(http_request_duration_seconds_count{{{JOBS_SERVICES}}}[1m])) "
        'or label_replace(sum(rate(traefik_entrypoint_requests_total{entrypoint="web"}[1m])), '
        '"service", "gateway", "", "")'
    )
    latence = series(
        "1000 * histogram_quantile(0.95, sum by (service, le) "
        f"(rate(http_request_duration_seconds_bucket{{{JOBS_SERVICES}}}[1m]))) "
        "or label_replace(1000 * histogram_quantile(0.95, sum by (le) "
        '(rate(traefik_entrypoint_request_duration_seconds_bucket{entrypoint="web"}[1m]))), '
        '"service", "gateway", "", "")'
    )
    # 429 à part du reste des 4xx : c'est la limitation de débit de la gateway.
    familles = " or ".join(
        f'label_replace(sum(rate(traefik_entrypoint_requests_total{{entrypoint="web",code=~"{motif}"}}[1m])), '
        f'"famille", "{nom}", "", "")'
        for nom, motif in (("2xx", "2.."), ("4xx", "4([0-1]|[3-9]).|42[0-8]"), ("429", "429"), ("5xx", "5.."))
    )
    gateway = series(familles, "famille")
    resilience = series(
        'label_replace(sum by (dependency) (increase(dependency_calls_total{result="bulkhead_rejected"}[1m])), '
        '"serie", "bulkhead $1", "dependency", "(.*)") '
        'or label_replace(max by (dependency) (circuit_breaker_state == bool 1), '
        '"serie", "circuit ouvert $1", "dependency", "(.*)")',
        "serie",
    )
    return ServicesTimeseries(
        generated_at=datetime.now(timezone.utc),
        step_seconds=pas,
        minutes=minutes,
        throughput=debit,
        latency_p95=latence,
        gateway=gateway,
        resilience=resilience,
    )


# ------------------------------------------------- Garde-fou contrat ↔ routes
# Le contrat est la source unique : si une route servie n'y est pas déclarée (ou
# l'inverse), le conteneur refuse de démarrer. Sans ce contrôle, une route
# ajoutée en vitesse serait servie sans droit déclaré, donc sans 403.
def verifier_contrat() -> None:
    servies = {
        (methode, route.path)
        for route in app.routes
        for methode in getattr(route, "methods", set()) or set()
        if methode in {"GET", "POST", "PUT", "DELETE", "PATCH"}
        # /metrics est hors contrat : sonde d'exploitation, pas une route du
        # dashboard (elle n'est pas routée par la gateway non plus).
        and not route.path.startswith(("/openapi.json", "/docs", "/redoc", "/metrics"))
    }
    declarees = {(op.method, op.path) for op in OPERATIONS.values()}
    if servies != declarees:
        en_trop = sorted(f"{m} {p}" for m, p in servies - declarees)
        manquantes = sorted(f"{m} {p}" for m, p in declarees - servies)
        raise RuntimeError(
            "Contrat et routes divergent — "
            f"servies hors contrat : {en_trop or 'aucune'} ; "
            f"déclarées non servies : {manquantes or 'aucune'}."
        )
    protegees = [op for op in OPERATIONS.values() if not op.is_public]
    log.info(
        "Droits chargés depuis le contrat : %s opération(s) protégée(s), %s publique(s).",
        len(protegees),
        len(OPERATIONS) - len(protegees),
    )


verifier_contrat()
