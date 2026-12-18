"""
Catalogue produits déterministe (même graine = mêmes produits).

Source unique des product_id : data/seed/catalog_products.json alimente à la
fois PostgreSQL (lignes de commande, stock) et MongoDB, pour que le lien
logique product_id reste cohérent entre les deux bases.
"""
from __future__ import annotations

import datetime as dt
import random
import re
import unicodedata

BRANDS = ["Aria", "Nomad", "Pulse", "Vertex", "Loop", "Kairo", "Lumio", "Zephyr", "Orbit", "Solen"]
COLORS = ["Noir", "Blanc", "Gris anthracite", "Bleu nuit", "Vert sauge", "Sable", "Rouge"]
MODELS = ["X", "Air", "Pro", "Lite", "Max", "One", "Go", "S", "Neo", "Studio", "Sport", "Plus"]

CATEGORIES = {
    "Audio": [("Casque audio", 59, 249, 1.0), ("Écouteurs sans fil", 29, 179, 1.4),
              ("Écouteurs sport", 25, 89, 1.1), ("Enceinte Bluetooth", 35, 199, 0.8)],
    "Chaussures": [("Sneakers", 59, 139, 1.3), ("Chaussures de running", 69, 169, 1.0),
                   ("Boots", 89, 189, 0.5), ("Sandales", 25, 69, 0.6)],
    "Accessoires": [("Chargeur rapide", 15, 49, 1.6), ("Câble USB-C", 8, 25, 1.8),
                    ("Batterie externe", 19, 69, 1.2), ("Coque de protection", 9, 35, 1.5)],
    "Bagagerie": [("Sac à dos", 39, 129, 1.0), ("Valise cabine", 69, 189, 0.5),
                  ("Sacoche ordinateur", 29, 89, 0.7)],
    "Wearable": [("Montre connectée", 79, 249, 0.9), ("Bracelet d'activité", 29, 99, 0.9),
                 ("Bague connectée", 149, 299, 0.2)],
    "Maison connectée": [("Ampoule connectée", 9, 39, 1.0), ("Prise connectée", 12, 35, 1.0),
                         ("Caméra de sécurité", 39, 159, 0.6), ("Thermostat connecté", 79, 199, 0.3)],
}

FLAGSHIPS = [
    ("Casque audio Aria X", "Audio", "Casque audio", "Aria", 8999, 3.0),
    ("Sneakers Urban Run", "Chaussures", "Sneakers", "Vertex", 7400, 3.0),
    ("Chargeur rapide 65 W", "Accessoires", "Chargeur rapide", "Nomad", 2490, 3.0),
    ("Écouteurs sport Loop", "Audio", "Écouteurs sport", "Loop", 3990, 2.5),
    ("Sac à dos Transit", "Bagagerie", "Sac à dos", "Orbit", 5900, 1.8),
    ("Montre connectée Pulse", "Wearable", "Montre connectée", "Pulse", 14900, 2.0),
]

def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")

def _attributes(rng: random.Random, sub: str, price_eur: float) -> dict:
    if sub in ("Casque audio", "Écouteurs sans fil", "Écouteurs sport", "Enceinte Bluetooth"):
        a = {"battery_hours": rng.choice([6, 8, 10, 20, 24, 30, 40]),
             "connectivity": rng.choice(["Bluetooth 5.3", "Bluetooth 5.4"]),
             "noise_cancelling": price_eur > 80 and rng.random() < 0.8,
             "weight_g": rng.randint(5, 9) if "Écouteurs" in sub else rng.randint(180, 950),
             "color": rng.choice(COLORS)}
        if sub == "Écouteurs sport":
            a["water_resistance"] = rng.choice(["IPX4", "IPX5", "IP67"])
        return a
    if sub in ("Sneakers", "Chaussures de running", "Boots", "Sandales"):
        lo = rng.choice([36, 38, 39])
        return {"sizes_available": list(range(lo, rng.choice([44, 45, 46]) + 1)),
                "material": rng.choice(["Cuir", "Mesh recyclé", "Daim", "Toile", "Synthétique"]),
                "gender": rng.choice(["Homme", "Femme", "Mixte"]),
                "color": rng.choice(COLORS)}
    if sub in ("Chargeur rapide", "Câble USB-C", "Batterie externe", "Coque de protection"):
        a = {"compatible_with": rng.sample(["iPhone", "Android", "iPad", "MacBook", "Switch"], k=rng.randint(1, 3))}
        if sub == "Chargeur rapide":
            a |= {"power_w": rng.choice([20, 30, 45, 65, 100]), "ports": rng.randint(1, 3)}
        elif sub == "Câble USB-C":
            a |= {"length_m": rng.choice([0.5, 1, 2, 3]), "max_power_w": rng.choice([60, 100, 240])}
        elif sub == "Batterie externe":
            a |= {"capacity_mah": rng.choice([5000, 10000, 20000, 26800]), "power_w": rng.choice([18, 22, 45, 65])}
        else:
            a |= {"material": rng.choice(["Silicone", "TPU", "Cuir"]), "magsafe": rng.random() < 0.5}
        return a
    if sub in ("Sac à dos", "Valise cabine", "Sacoche ordinateur"):
        return {"volume_l": rng.choice([12, 18, 22, 28, 35, 40]),
                "weight_kg": round(rng.uniform(0.4, 3.2), 1),
                "waterproof": rng.random() < 0.6,
                "laptop_max_inches": rng.choice([None, 13, 14, 15.6, 16]),
                "color": rng.choice(COLORS)}
    if sub in ("Montre connectée", "Bracelet d'activité", "Bague connectée"):
        return {"battery_days": rng.choice([2, 5, 7, 10, 14]),
                "water_resistance_atm": rng.choice([3, 5, 10]),
                "gps": price_eur > 120,
                "sensors": rng.sample(["cardio", "SpO2", "température", "ECG", "sommeil"], k=rng.randint(2, 4))}
    return {"protocol": rng.choice(["Wi-Fi", "Zigbee", "Matter", "Thread"]),
            "voice_assistants": rng.sample(["Alexa", "Google Assistant", "Siri"], k=rng.randint(1, 3)),
            "power_w": rng.choice([5, 9, 12, 15, 30])}

def build_catalog(n_products: int, seed: int, now: dt.datetime) -> list[dict]:
    """Retourne n produits (dicts prêts pour MongoDB, dates en ISO 8601)."""
    rng = random.Random(seed)
    products: list[dict] = []
    used_names: set[str] = set()

    def add(name, category, sub, brand, price_cents, popularity, status="active"):
        pid = len(products) + 1
        created = now - dt.timedelta(days=rng.randint(200, 900))
        doc = {
            "product_id": pid,
            "sku": f"{slugify(category)[:3].upper()}-{slugify(brand)[:3].upper()}-{len(products) + 1:05d}",
            "name": name,
            "slug": slugify(name),
            "brand": brand,
            "category": category,
            "subcategory": sub,
            "description": f"{sub} {brand} — conçu pour un usage quotidien, garantie 2 ans.",
            "price_cents": price_cents,
            "currency": "EUR",
            "status": status,
            "attributes": _attributes(rng, sub, price_cents / 100),
            "tags": sorted({slugify(category), slugify(sub), slugify(brand)}),
            "rating": {"average": round(rng.uniform(3.4, 4.9), 1), "count": rng.randint(3, 2500)},
            "popularity": round(popularity, 3),
            "created_at": created.isoformat(),
            "updated_at": (created + dt.timedelta(days=rng.randint(0, 150))).isoformat(),
            "archived_at": None,
        }
        products.append(doc)
        used_names.add(name)

    for name, cat, sub, brand, cents, pop in FLAGSHIPS:
        add(name, cat, sub, brand, cents, pop)

    flat = [(cat, sub, lo, hi, pop) for cat, subs in CATEGORIES.items() for sub, lo, hi, pop in subs]
    weights = [f[4] for f in flat]
    while len(products) < n_products:
        cat, sub, lo, hi, pop = rng.choices(flat, weights=weights)[0]
        brand = rng.choice(BRANDS)
        name = f"{sub} {brand} {rng.choice(MODELS)}"
        if name in used_names:
            name = f"{name} {rng.randint(2, 9)}"
            if name in used_names:
                continue
        euros = rng.randint(lo, hi)
        cents = euros * 100 + rng.choice([0, 90, 99])
        popularity = pop * rng.lognormvariate(0, 0.7) * (2.0 if euros < 50 else 1.0 if euros < 120 else 0.45)
        add(name, cat, sub, brand, cents, popularity)

    for p in rng.sample(products[len(FLAGSHIPS):], k=max(1, n_products // 25)):
        p["status"] = "inactive"
        p["archived_at"] = (now - dt.timedelta(days=rng.randint(10, 90))).isoformat()
    return products
