# Seeder — données de démonstration (historique)

Conteneur **one-shot** qui remplit PostgreSQL avec un historique réaliste et écrit
`data/seed/catalog_products.json` (300 produits) réutilisé par MongoDB.

Graine fixe `SEED_RANDOM_SEED=42` → **mêmes données pour toute l'équipe**.
`market_seed/catalog.py` est la **source unique des `product_id`** (entiers positifs : `1`, `2`, …).
Ne recharge pas une base déjà remplie sans `--force`.

Contenu : 120 000 commandes sur 180 jours, 20 000 clients, 6 entrepôts, paiements, réservations,
mouvements de stock, 7 utilisateurs (bcrypt), logs applicatifs.

- **Technologie :** Python (psycopg)
- **Lancement :** `python market.py seed [--force]`
- **Étape du projet :** 1 ✅
- À ne pas confondre avec [`../streaming/event-producer/`](../streaming/event-producer) : activité **en direct** vers Kafka.
