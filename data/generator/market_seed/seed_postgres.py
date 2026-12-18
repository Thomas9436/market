"""
Génère les données de démonstration de PostgreSQL (orders, inventory, payments,
auth, ops). Paramètres lus dans l'environnement.

Les données respectent les invariants vérifiés par data/postgres/tests/verify.sql :
  * total d'une commande = somme de ses lignes ;
  * paiement refusé <=> montant > 20000 centimes ;
  * commande PAYMENT_FAILED / CANCELLED => réservations RELEASED ;
  * stock.reserved = somme des réservations RESERVED ;
  * stock physique = somme des mouvements.

Usage : python -m market_seed.seed_postgres [--force]
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import random
import sys
import time
import unicodedata
import uuid
from collections import defaultdict
from itertools import accumulate
from pathlib import Path
from zoneinfo import ZoneInfo

import bcrypt
import psycopg
from faker import Faker

from .catalog import build_catalog

TZ = ZoneInfo("Europe/Paris")
PAYMENT_LIMIT_CENTS = 20_000

CITIES = [
    ("Paris", "75011", "Île-de-France", 22), ("Boulogne-Billancourt", "92100", "Île-de-France", 4),
    ("Saint-Denis", "93200", "Île-de-France", 3), ("Versailles", "78000", "Île-de-France", 2),
    ("Lyon", "69003", "Auvergne-Rhône-Alpes", 8), ("Grenoble", "38000", "Auvergne-Rhône-Alpes", 3),
    ("Clermont-Ferrand", "63000", "Auvergne-Rhône-Alpes", 2), ("Marseille", "13006", "Provence-Alpes-Côte d'Azur", 7),
    ("Nice", "06000", "Provence-Alpes-Côte d'Azur", 4), ("Toulon", "83000", "Provence-Alpes-Côte d'Azur", 2),
    ("Lille", "59000", "Hauts-de-France", 5), ("Amiens", "80000", "Hauts-de-France", 2),
    ("Bordeaux", "33000", "Nouvelle-Aquitaine", 5), ("Limoges", "87000", "Nouvelle-Aquitaine", 1),
    ("Nantes", "44000", "Pays de la Loire", 5), ("Angers", "49000", "Pays de la Loire", 2),
    ("Toulouse", "31000", "Occitanie", 6), ("Montpellier", "34000", "Occitanie", 4),
    ("Strasbourg", "67000", "Grand Est", 4), ("Reims", "51100", "Grand Est", 2),
    ("Rennes", "35000", "Bretagne", 4), ("Brest", "29200", "Bretagne", 1),
    ("Rouen", "76000", "Normandie", 2), ("Caen", "14000", "Normandie", 2),
    ("Dijon", "21000", "Bourgogne-Franche-Comté", 2), ("Tours", "37000", "Centre-Val de Loire", 2),
]

WAREHOUSES = [
    ("WH-PAR-N", "Entrepôt Paris Nord", "Gonesse", "Île-de-France", 48.98680, 2.44920, 120_000, 0.915),
    ("WH-LYO-S", "Entrepôt Lyon Sud", "Corbas", "Auvergne-Rhône-Alpes", 45.66810, 4.90170, 90_000, 0.61),
    ("WH-LIL", "Entrepôt Lille", "Lesquin", "Hauts-de-France", 50.58900, 3.11100, 60_000, 0.78),
    ("WH-MRS", "Entrepôt Marseille", "Vitrolles", "Provence-Alpes-Côte d'Azur", 43.46000, 5.24860, 70_000, 0.45),
    ("WH-BOD", "Entrepôt Bordeaux", "Mérignac", "Nouvelle-Aquitaine", 44.84470, -0.64640, 50_000, 0.70),
    ("WH-NTE", "Entrepôt Nantes", "Carquefou", "Pays de la Loire", 47.29780, -1.49070, 55_000, 0.83),
]
REGION_TO_WH = {
    "Île-de-France": "WH-PAR-N", "Hauts-de-France": "WH-LIL", "Normandie": "WH-PAR-N", "Grand Est": "WH-PAR-N",
    "Centre-Val de Loire": "WH-PAR-N", "Bourgogne-Franche-Comté": "WH-LYO-S", "Auvergne-Rhône-Alpes": "WH-LYO-S",
    "Provence-Alpes-Côte d'Azur": "WH-MRS", "Occitanie": "WH-MRS", "Nouvelle-Aquitaine": "WH-BOD",
    "Pays de la Loire": "WH-NTE", "Bretagne": "WH-NTE",
}
HOUR_WEIGHTS = [3, 2, 1, 1, 1, 2, 6, 14, 30, 42, 52, 68, 82, 96, 110, 104, 92, 112, 116, 74, 88, 70, 45, 20]
WEEKDAY_FACTOR = [0.95, 0.93, 0.97, 1.0, 1.08, 1.15, 1.2]
CRITICAL_PRODUCTS = {"Casque audio Aria X": 12, "Sneakers Urban Run": 8, "Montre connectée Pulse": 6}

DEMO_USERS = [
    ("admin@market.test", "Alex Durand", ["admin"], "DEMO_ADMIN_PASSWORD", True),
    ("catalog@market.test", "Camille Bernard", ["catalog_manager"], "DEMO_CATALOG_PASSWORD", True),
    ("analyst@market.test", "Hugo Petit", ["analyst"], "DEMO_ANALYST_PASSWORD", True),
    ("lea.martin@market.test", "Léa Martin", ["analyst"], "DEMO_ANALYST_PASSWORD", True),
    ("logistics@market.test", "Karim Haddad", ["logistics"], "DEMO_LOGISTICS_PASSWORD", True),
    ("ops.lead@market.test", "Nora Lefèvre", ["logistics", "analyst"], "DEMO_LOGISTICS_PASSWORD", True),
    ("ancien.stagiaire@market.test", "Tom Girard", ["analyst"], "DEMO_ANALYST_PASSWORD", False),
]
SERVICE_ACCOUNTS = [
    ("svc-orders", "Service Commandes : réserve/rend le stock, encaisse, lit le catalogue",
     ["inventory:reserve", "inventory:release", "payments:charge", "catalog:read"], "SVC_ORDERS_CLIENT_SECRET"),
    ("svc-catalog", "Service Catalogue : crée et supprime les lignes de stock d'un produit",
     ["inventory:write", "inventory:delete"], "SVC_CATALOG_CLIENT_SECRET"),
    ("svc-streaming", "Job Spark Streaming : lit le stock restant",
     ["inventory:read"], "SVC_STREAMING_CLIENT_SECRET"),
    ("svc-shop", "Site e-commerce (ui/shop) : lit le catalogue et passe les commandes des clients",
     ["catalog:read", "orders:write", "inventory:read"], "SVC_SHOP_CLIENT_SECRET"),
]
ROLE_IDS = {"admin": 1, "catalog_manager": 2, "analyst": 3, "logistics": 4, "service_account": 5}

def env(name: str, default: str | None = None) -> str:
    val = os.environ.get(name, default)
    if val is None:
        sys.exit(f"Variable d'environnement manquante : {name} (lancez `python market.py env`).")
    return val

def ascii_lower(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace(" ", "")

def log(msg: str) -> None:
    print(f"  · {msg}", flush=True)

class Seeder:
    def __init__(self) -> None:
        self.seed = int(env("SEED_RANDOM_SEED", "42"))
        self.days = int(env("SEED_DAYS", "180"))
        self.n_orders = int(env("SEED_ORDERS", "120000"))
        self.n_customers = int(env("SEED_CUSTOMERS", "20000"))
        self.n_products = int(env("SEED_PRODUCTS", "300"))
        self.rng = random.Random(self.seed)
        self.fake = Faker("fr_FR")
        self.fake.seed_instance(self.seed)
        self.now = dt.datetime.now(TZ).replace(microsecond=0)
        self.start = (self.now - dt.timedelta(days=self.days - 1)).replace(hour=0, minute=0, second=0)

    def build_catalog(self) -> None:
        self.products = build_catalog(self.n_products, self.seed, self.now)
        out = Path(env("SEED_OUTPUT_DIR", "/seed")) / "catalog_products.json"
        try:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(json.dumps(self.products, ensure_ascii=False, indent=1), encoding="utf-8")
        except PermissionError:
            print(f"  ! impossible d'écrire {out} (droits). Corrigez avec : chmod 777 data/seed", file=sys.stderr)
        self.by_id = {p["product_id"]: p for p in self.products}
        for p in self.products:
            p["_archived"] = dt.datetime.fromisoformat(p["archived_at"]) if p["archived_at"] else None
        log(f"catalogue : {len(self.products)} produits -> {out} (partagé avec MongoDB)")

    def build_assortment(self) -> None:
        self.wh_ids = {w[0]: i + 1 for i, w in enumerate(WAREHOUSES)}
        self.carriers: dict[str, list[int]] = {}
        for p in self.products:
            k = self.rng.randint(3, len(WAREHOUSES))
            whs = set(self.rng.sample(list(self.wh_ids.values()), k))
            whs.add(self.wh_ids["WH-PAR-N"])
            self.carriers[p["product_id"]] = sorted(whs)

    def build_customers(self) -> None:
        city_w = [c[3] for c in CITIES]
        self.customers = []
        emails: set[str] = set()
        for i in range(1, self.n_customers + 1):
            first, last = self.fake.first_name(), self.fake.last_name()
            base = f"{ascii_lower(first)}.{ascii_lower(last)}"
            email = f"{base}@{self.rng.choice(['exemple.fr', 'mail.test', 'courriel.test', 'demo.market.test'])}"
            n = 2
            while email in emails:
                email = f"{base}{n}@{email.split('@')[1]}"
                n += 1
            emails.add(email)
            city, cp, region, _ = self.rng.choices(CITIES, weights=city_w)[0]
            created = self.start - dt.timedelta(days=self.rng.randint(1, 900))
            seg = self.rng.choices(["STANDARD", "PREMIUM", "VIP"], weights=[80, 16, 4])[0]
            self.customers.append((
                i, f"CUS-{i:07d}", email, first, last, self.fake.phone_number()[:20],
                self.fake.date_of_birth(minimum_age=18, maximum_age=80), city, cp, region, "FR", seg,
                self.rng.random() < 0.45, created, created))
        self.customer_weights = [self.rng.paretovariate(1.6) for _ in self.customers]
        log(f"clients : {len(self.customers)}")

    def order_times(self) -> list[dt.datetime]:
        """Répartit n commandes dans le temps : tendance, jour de semaine, soldes, courbe horaire."""
        day_w = []
        for d in range(self.days):
            day = self.start + dt.timedelta(days=d)
            w = (1 + 0.6 * d / self.days) * WEEKDAY_FACTOR[day.weekday()]
            if dt.date(day.year, 6, 24) <= day.date() <= dt.date(day.year, 7, 7):
                w *= 1.6
            if day.date() == self.now.date():
                w *= sum(HOUR_WEIGHTS[: self.now.hour]) / sum(HOUR_WEIGHTS) + \
                     HOUR_WEIGHTS[self.now.hour] / sum(HOUR_WEIGHTS) * self.now.minute / 60
            day_w.append(w)
        times = []
        for d in self.rng.choices(range(self.days), weights=day_w, k=self.n_orders):
            day = self.start + dt.timedelta(days=d)
            max_h = self.now.hour if day.date() == self.now.date() else 23
            h = self.rng.choices(range(max_h + 1), weights=HOUR_WEIGHTS[: max_h + 1])[0]
            t = day.replace(hour=h, minute=self.rng.randint(0, 59), second=self.rng.randint(0, 59))
            if t >= self.now - dt.timedelta(seconds=30):
                t = self.now - dt.timedelta(seconds=self.rng.randint(30, 3600))
            times.append(t)
        times.sort()
        return times

    def status_for(self, created: dt.datetime, total: int) -> tuple[str, str | None]:
        age = self.now - created
        if total > PAYMENT_LIMIT_CENTS:
            return "PAYMENT_FAILED", "PAYMENT_REFUSED_AMOUNT_LIMIT"
        if age > dt.timedelta(hours=6) and self.rng.random() < 0.015:
            return "CANCELLED", "CUSTOMER_REQUEST"
        if age < dt.timedelta(minutes=3):
            return self.rng.choices(["PENDING", "STOCK_RESERVED", "PAID"], weights=[3, 3, 4])[0], None
        if age < dt.timedelta(hours=2):
            return "PAID", None
        if age < dt.timedelta(hours=30):
            return "IN_PREPARATION", None
        if age < dt.timedelta(days=4):
            return "SHIPPED", None
        return "DELIVERED", None

    def history_for(self, created: dt.datetime, status: str) -> list[tuple]:
        """Chemin d'états cohérent avec status_transitions, horodaté."""
        r = self.rng
        t1 = created + dt.timedelta(seconds=r.randint(1, 3))
        t2 = t1 + dt.timedelta(seconds=r.randint(2, 6))
        t3 = created + dt.timedelta(minutes=r.randint(60, 110))
        t4 = created + dt.timedelta(hours=r.randint(18, 29))
        t5 = t4 + dt.timedelta(hours=r.randint(40, 90))
        paths = {
            "PENDING": [(None, "PENDING", created)],
            "STOCK_RESERVED": [(None, "PENDING", created), ("PENDING", "STOCK_RESERVED", t1)],
            "PAID": [(None, "PENDING", created), ("PENDING", "STOCK_RESERVED", t1), ("STOCK_RESERVED", "PAID", t2)],
            "PAYMENT_FAILED": [(None, "PENDING", created), ("PENDING", "STOCK_RESERVED", t1),
                               ("STOCK_RESERVED", "PAYMENT_FAILED", t2)],
        }
        paths["IN_PREPARATION"] = paths["PAID"] + [("PAID", "IN_PREPARATION", t3)]
        paths["SHIPPED"] = paths["IN_PREPARATION"] + [("IN_PREPARATION", "SHIPPED", t4)]
        paths["DELIVERED"] = paths["SHIPPED"] + [("SHIPPED", "DELIVERED", t5)]
        paths["CANCELLED"] = paths["PAID"] + [("PAID", "CANCELLED", created + dt.timedelta(minutes=r.randint(5, 300)))]
        return [(f, t, min(ts, self.now)) for f, t, ts in paths[status]]

    def build_orders(self) -> None:
        r = self.rng
        prods = self.products
        pop_cum = list(accumulate(p["popularity"] for p in prods))
        cust_cum = list(accumulate(self.customer_weights))
        self.orders, self.items, self.history, self.idem = [], [], [], []
        self.payments, self.reservations = [], []
        self.reserved = defaultdict(int)
        self.sales = []
        order_id = 10_000
        for created in self.order_times():
            c = r.choices(self.customers, cum_weights=cust_cum)[0]
            region = c[9]
            n_lines = r.choices([1, 2, 3, 4], weights=[64, 24, 9, 3])[0]
            chosen: list[dict] = []
            while len(chosen) < n_lines:
                p = r.choices(prods, cum_weights=pop_cum)[0]
                if p in chosen or (p["_archived"] and created >= p["_archived"]):
                    continue
                chosen.append(p)
            lines = []
            for p in chosen:
                qty = r.choices([1, 2, 3], weights=[91, 7, 2])[0]
                carriers = self.carriers[p["product_id"]]
                pref = self.wh_ids[REGION_TO_WH[region]]
                wh = pref if pref in carriers and r.random() < 0.85 else r.choice(carriers)
                lines.append((p, qty, wh))
            total = sum(p["price_cents"] * q for p, q, _ in lines)
            status, reason = self.status_for(created, total)
            hist = self.history_for(created, status)
            updated = hist[-1][2]
            order_id += 1
            ref = f"ORD-{order_id:08d}"
            channel = r.choices(["WEB", "MOBILE_APP", "MARKETPLACE"], weights=[52, 38, 10])[0]
            self.orders.append((order_id, c[0], status, channel, len(lines), total, "EUR",
                                c[7], region, reason, created, updated))
            for f, t, ts in hist:
                self.history.append((order_id, created, f, t, reason if t in ("PAYMENT_FAILED", "CANCELLED") else None, ts))
            self.idem.append((uuid.UUID(int=r.getrandbits(128)).hex, hashlib.sha256(ref.encode()).hexdigest(),
                              order_id, created, 201, created))

            res_status = {"PENDING": None, "STOCK_RESERVED": "RESERVED", "PAID": "RESERVED",
                          "IN_PREPARATION": "RESERVED", "SHIPPED": "CONSUMED", "DELIVERED": "CONSUMED",
                          "PAYMENT_FAILED": "RELEASED", "CANCELLED": "RELEASED"}[status]
            res_expiry = created + (dt.timedelta(minutes=15) if status == "STOCK_RESERVED" else dt.timedelta(days=7))
            for line_no, (p, qty, wh) in enumerate(lines, start=1):
                self.items.append((order_id, created, line_no, p["product_id"], p["name"], wh, qty, p["price_cents"]))
                if res_status:
                    self.reservations.append((uuid.UUID(int=r.getrandbits(128)), order_id, p["product_id"], wh, qty,
                                              res_status, created, updated, res_expiry))
                if res_status == "RESERVED":
                    self.reserved[(p["product_id"], wh)] += qty
                if res_status == "CONSUMED":
                    shipped_at = next(ts for f, t, ts in hist if t == "SHIPPED")
                    self.sales.append((p["product_id"], wh, qty, shipped_at, ref))

            if status != "PENDING":
                pay_status = {"STOCK_RESERVED": "PENDING", "PAYMENT_FAILED": "REFUSED",
                              "CANCELLED": "REFUNDED"}.get(status, "AUTHORIZED")
                method = r.choices(["CARD", "PAYPAL", "APPLE_PAY", "GIFT_CARD"], weights=[64, 20, 13, 3])[0]
                processed = None if pay_status == "PENDING" else hist[2][2] if len(hist) > 2 else updated
                self.payments.append((
                    uuid.UUID(int=r.getrandbits(128)), order_id, total, "EUR", method, pay_status,
                    "AMOUNT_LIMIT_EXCEEDED" if pay_status == "REFUSED" else None,
                    f"pay-{order_id}", f"PSP-{r.getrandbits(40):010X}",
                    f"{r.randint(0, 9999):04d}" if method == "CARD" else None,
                    round(min(0.999, r.betavariate(1.2, 12) + (0.35 if total > PAYMENT_LIMIT_CENTS else 0)), 3),
                    created, processed, updated if pay_status == "REFUNDED" else None))
        failed = sum(1 for o in self.orders if o[2] == "PAYMENT_FAILED")
        log(f"commandes : {len(self.orders)} ({len(self.items)} lignes), "
            f"paiements refusés : {failed} ({100 * failed / len(self.orders):.1f} %)")

    def build_stock(self) -> None:
        r = self.rng
        self.stock, self.movements = [], []
        sold = defaultdict(int)
        for pid, wh, qty, _, _ in self.sales:
            sold[(pid, wh)] += qty
        critical_ids = {p["product_id"]: n for p in self.products for name, n in CRITICAL_PRODUCTS.items()
                        if p["name"] == name}
        for code, *_rest, capacity, fill in WAREHOUSES:
            wh = self.wh_ids[code]
            lines = [p for p in self.products if wh in self.carriers[p["product_id"]]]
            weights = [(0.15 if p["status"] == "inactive" else 1) * p["popularity"] * r.uniform(0.5, 1.5) for p in lines]
            plan = []
            for p, w in zip(lines, weights):
                pid = p["product_id"]
                res = self.reserved[(pid, wh)]
                safety = 5 if pid in critical_ids else r.choice([10, 15, 20, 25])
                if pid in critical_ids:
                    fixed = res + max(0, critical_ids[pid] // len(self.carriers[pid]) + r.randint(-1, 1))
                elif r.random() < 0.03:
                    fixed = res + r.randint(0, safety)
                else:
                    fixed = None
                plan.append((p, w, fixed, safety))
            target = capacity * fill - sum(f for _, _, f, _ in plan if f is not None)
            total_w = sum(w for _, w, f, _ in plan if f is None)
            for p, w, fixed, safety in plan:
                pid = p["product_id"]
                res = self.reserved[(pid, wh)]
                qty = fixed if fixed is not None else max(res, round(target * w / total_w))
                self.stock.append((pid, wh, qty, res, safety, 0, self.now))
                s = sold[(pid, wh)]
                restock_total = int(0.6 * s)
                initial = qty + s - restock_total
                if initial > 0:
                    self.movements.append((pid, wh, initial, "INITIAL_LOAD", "SEED", self.start - dt.timedelta(days=1)))
                weeks = max(1, self.days // 7)
                remaining = restock_total
                for k in range(weeks):
                    chunk = remaining if k == weeks - 1 else restock_total // weeks
                    if chunk > 0:
                        self.movements.append((pid, wh, chunk, "RESTOCK", f"PO-{wh}-{k:03d}",
                                               self.start + dt.timedelta(days=7 * k + 1, hours=6)))
                    remaining -= chunk
        for pid, wh, qty, ts, ref in self.sales:
            self.movements.append((pid, wh, -qty, "SALE", ref, ts))
        self.movements.sort(key=lambda m: m[5])
        log(f"stock : {len(self.stock)} lignes produit×entrepôt, {len(self.movements)} mouvements")

    def build_logs(self) -> None:
        r = self.rng
        self.logs = []
        services = ["api-gateway", "orders-service", "stock-service", "payment-service",
                    "catalog-service", "auth-service", "spark-jobs"]
        templates = [
            ("api-gateway", "INFO", "http.request", "Requête traitée", "GET", "/v1/orders", 200, 30),
            ("orders-service", "INFO", "order.created", "Commande créée (saga démarrée)", "POST", "/v1/orders", 201, 20),
            ("payment-service", "WARN", "payment.refused", "Paiement refusé : montant > 200 €", "POST", "/v1/payments", 402, 5),
            ("orders-service", "INFO", "saga.compensated", "Paiement refusé : stock rendu (compensation)", None, None, None, 5),
            ("api-gateway", "WARN", "auth.unauthorized", "Jeton absent ou expiré", "GET", "/v1/orders", 401, 4),
            ("orders-service", "WARN", "auth.forbidden", "Rôle insuffisant pour créer une commande", "POST", "/v1/orders", 403, 3),
            ("catalog-service", "WARN", "auth.forbidden", "Rôle insuffisant pour la mutation updateProduct", "POST", "/graphql", 403, 2),
            ("stock-service", "INFO", "stock.reserved", "Stock réservé", "POST", "/v1/inventory/reservations", 201, 15),
            ("orders-service", "ERROR", "circuit.opened", "Circuit breaker OUVERT vers stock-service", None, None, None, 0.4),
            ("spark-jobs", "WARN", "kafka.lag.high", "Lag consommateur > 1000 messages", None, None, None, 0.6),
            ("auth-service", "INFO", "auth.login", "Connexion réussie", "POST", "/v1/auth/login", 200, 6),
            ("auth-service", "WARN", "auth.login_failed", "Mot de passe incorrect", "POST", "/v1/auth/login", 401, 1.5),
            ("payment-service", "ERROR", "http.error", "Timeout du prestataire de paiement", "POST", "/v1/payments", 504, 0.5),
        ]
        users = [("u-admin", ["admin"]), ("u-analyst", ["analyst"]), ("u-catalog", ["catalog_manager"]),
                 ("u-logistics", ["logistics"]), ("svc-orders", ["service_account"])]
        w = [t[7] for t in templates]
        for d in range(21):
            day = (self.now - dt.timedelta(days=d)).replace(hour=0, minute=0, second=0)
            for _ in range(r.randint(600, 900)):
                svc, lvl, ev, msg, meth, path, code, _w = r.choices(templates, weights=w)[0]
                ts = day + dt.timedelta(seconds=r.randint(0, 86_399))
                if ts > self.now:
                    continue
                sub, roles = r.choice(users)
                if ev == "auth.forbidden":
                    sub, roles = ("u-analyst", ["analyst"]) if svc == "orders-service" else ("u-logistics", ["logistics"])
                if ev == "auth.unauthorized":
                    sub, roles = None, None
                self.logs.append((ts, svc, lvl, ev, msg, f"{r.getrandbits(128):032x}", f"{r.getrandbits(64):016x}",
                                  sub, roles, meth, path, code, r.randint(3, 400) if meth else None,
                                  json.dumps({"seed": True})))
        self.logs.sort(key=lambda x: x[0])
        assert set(services) >= {t[0] for t in templates}
        log(f"logs applicatifs : {len(self.logs)} lignes sur 21 jours")

    @staticmethod
    def copy(cur, table: str, cols: str, rows) -> None:
        with cur.copy(f"COPY {table} ({cols}) FROM STDIN") as cp:
            for row in rows:
                cp.write_row(row)

    def write(self, conn) -> None:
        with conn.cursor() as cur:
            cur.execute("SELECT orders.ensure_monthly_partitions(%s, 3)", ((self.start - dt.timedelta(days=31)).date(),))
            cur.execute("SELECT ops.ensure_log_partitions(30, 7)")

            log("écriture inventory…")
            self.copy(cur, "inventory.warehouses",
                      "warehouse_id, code, name, city, region, latitude, longitude, capacity_units",
                      [(i + 1, *w[:7]) for i, w in enumerate(WAREHOUSES)])
            self.copy(cur, "inventory.stock",
                      "product_id, warehouse_id, quantity, reserved, safety_stock, version, updated_at", self.stock)
            self.copy(cur, "inventory.reservations",
                      "reservation_id, order_id, product_id, warehouse_id, quantity, status, created_at, updated_at, expires_at",
                      self.reservations)
            self.copy(cur, "inventory.stock_movements",
                      "product_id, warehouse_id, delta, reason, reference, occurred_at", self.movements)

            log("écriture orders…")
            self.copy(cur, "orders.customers",
                      "customer_id, customer_ref, email, first_name, last_name, phone, birth_date, city, postal_code, "
                      "region, country_code, segment, marketing_opt_in, created_at, updated_at", self.customers)
            self.copy(cur, "orders.orders",
                      "order_id, customer_id, status, channel, item_count, total_cents, currency, shipping_city, "
                      "shipping_region, failure_reason, created_at, updated_at", self.orders)
            self.copy(cur, "orders.order_items",
                      "order_id, order_created_at, line_no, product_id, product_name_snapshot, warehouse_id, quantity, "
                      "unit_price_cents", self.items)
            self.copy(cur, "orders.order_status_history",
                      "order_id, order_created_at, from_status, to_status, reason, changed_at", self.history)
            self.copy(cur, "orders.idempotency_keys",
                      "idempotency_key, request_hash, order_id, order_created_at, response_status, created_at", self.idem)

            log("écriture payments…")
            self.copy(cur, "payments.payments",
                      "payment_id, order_id, amount_cents, currency, method, status, failure_reason, idempotency_key, "
                      "provider_ref, card_last4, risk_score, created_at, processed_at, refunded_at", self.payments)

            log("écriture auth (hachage bcrypt des mots de passe)…")
            uid = {}
            for email, name, roles, pw_var, active in DEMO_USERS:
                h = bcrypt.hashpw(env(pw_var).encode(), bcrypt.gensalt(rounds=12)).decode()
                cur.execute("INSERT INTO auth.users (email, full_name, password_hash, is_active) VALUES (%s,%s,%s,%s) "
                            "RETURNING user_id", (email, name, h, active))
                uid[email] = cur.fetchone()[0]
                for role in roles:
                    cur.execute("INSERT INTO auth.user_roles (user_id, role_id, granted_by) VALUES (%s,%s,%s)",
                                (uid[email], ROLE_IDS[role], uid.get("admin@market.test")))
            for client_id, desc, scopes, secret_var in SERVICE_ACCOUNTS:
                h = bcrypt.hashpw(env(secret_var).encode(), bcrypt.gensalt(rounds=12)).decode()
                cur.execute("INSERT INTO auth.service_accounts (client_id, description, secret_hash, scopes) "
                            "VALUES (%s,%s,%s,%s)", (client_id, desc, h, scopes))

            log("écriture ops.app_logs…")
            self.copy(cur, "ops.app_logs",
                      "ts, service, level, event, message, trace_id, span_id, user_sub, user_roles, http_method, "
                      "http_path, status_code, duration_ms, attributes", self.logs)

            cur.execute("SELECT setval('orders.orders_order_id_seq', (SELECT max(order_id) FROM orders.orders))")
            for seq_table, col in [("orders.customers", "customer_id"), ("inventory.warehouses", "warehouse_id"),
                                   ("inventory.stock_movements", "movement_id"),
                                   ("orders.order_status_history", "history_id")]:
                cur.execute(f"SELECT setval(pg_get_serial_sequence('{seq_table}', '{col}'), "
                            f"(SELECT max({col}) FROM {seq_table}))")
        conn.commit()
        with conn.cursor() as cur:
            conn.autocommit = True
            log("ANALYZE (statistiques du planificateur)…")
            cur.execute("ANALYZE")

def truncate_all(conn) -> None:
    with conn.cursor() as cur:
        cur.execute("""TRUNCATE orders.order_status_history, orders.idempotency_keys, orders.outbox,
                                 orders.order_items, orders.orders, orders.customers,
                                 inventory.stock_movements, inventory.reservations, inventory.stock, inventory.warehouses,
                                 payments.payments, auth.refresh_tokens, auth.user_roles, auth.users,
                                 auth.service_accounts, ops.app_logs, ops.purge_history RESTART IDENTITY CASCADE""")
        cur.execute("ALTER SEQUENCE orders.orders_order_id_seq RESTART WITH 10000")
    conn.commit()

def main() -> None:
    ap = argparse.ArgumentParser(description="Charge les données de démonstration Market dans PostgreSQL")
    ap.add_argument("--force", action="store_true", help="vide les tables avant de recharger")
    args = ap.parse_args()

    dsn = (f"host={env('POSTGRES_HOST', 'postgres')} port={env('POSTGRES_INTERNAL_PORT', '5432')} "
           f"dbname={env('POSTGRES_DB')} user={env('POSTGRES_USER')} password={env('POSTGRES_PASSWORD')}")
    for attempt in range(60):
        try:
            conn = psycopg.connect(dsn, application_name="market-seeder")
            with conn.cursor() as cur:
                cur.execute("SELECT to_regclass('ops.app_logs') IS NOT NULL")
                if cur.fetchone()[0]:
                    break
            conn.close()
        except psycopg.OperationalError:
            pass
        time.sleep(2)
    else:
        sys.exit("PostgreSQL ou ses schémas ne sont pas prêts après 120 s (voir `docker compose logs postgres`).")

    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM orders.orders")
        existing = cur.fetchone()[0]
    s = Seeder()
    print(f"▶ Générateur Market — graine {s.seed}, {s.days} jours, {s.n_orders} commandes, maintenant = {s.now:%Y-%m-%d %H:%M}")
    if existing and not args.force:
        s.build_catalog()
        print(f"✓ Données déjà présentes ({existing} commandes) : rien à faire. "
              f"Utilisez `python market.py seed --force` pour régénérer.")
        return
    if existing:
        log("--force : vidage des tables…")
        truncate_all(conn)
    t0 = time.time()
    s.build_catalog()
    s.build_assortment()
    s.build_customers()
    s.build_orders()
    s.build_stock()
    s.build_logs()
    s.write(conn)
    conn.close()
    print(f"✓ Données chargées en {time.time() - t0:.0f} s.")

if __name__ == "__main__":
    main()
