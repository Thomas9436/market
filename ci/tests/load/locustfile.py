"""Test de charge Market : un pic d'activité joué par la gateway (volet 3).

Lancé par `python market.py charge` (conteneur `load-test`, profil Compose
`charge`) : il passe par la SEULE porte d'entrée de la plateforme, la gateway,
avec de vrais jetons. Les jetons sont obtenus par `market.py` et transmis par
variables d'environnement : aucun mot de passe ici.

Le mélange reproduit une journée de boutique, du plus fréquent au plus rare :

- lire le catalogue (GraphQL, `searchProducts`) ;
- consulter la disponibilité d'un produit (`GET /v1/inventory/{id}`) ;
- lire les commandes et les chiffres du dashboard ;
- passer une VRAIE commande (`POST /v1/orders`) : la saga complète tourne
  (catalogue, réservation de stock, paiement), avec une clé d'idempotence
  propre à chaque commande.

Ce qu'on mesure : p50/p95/p99 par route, débit, taux d'erreur. Un `429` est
compté à part (« limitée ») : c'est la limitation de débit de la gateway qui
fait son travail, pas une panne. Un `503` d'un circuit ouvert ou d'un bulkhead
plein, lui, reste une erreur visible.
"""
import os
import random
import uuid

from locust import HttpUser, between, task

JETON_LECTURE = os.environ["LOAD_TOKEN_ANALYST"]
JETON_ECRITURE = os.environ["LOAD_TOKEN_ADMIN"]
# Produits bien approvisionnés et à moins de 200 € (au-delà, le paiement
# refuse : ce serait un test de la règle métier, pas de la charge).
PRODUITS = [int(p) for p in os.environ.get("LOAD_PRODUCTS", "261,141,99").split(",")]
RECHERCHES = ["casque", "montre", "enceinte", "lampe", "clavier", "sac", "café", "tapis"]


class Visiteur(HttpUser):
    wait_time = between(0.5, 1.5)

    def _entetes(self, jeton: str) -> dict:
        return {"Authorization": f"Bearer {jeton}", "accept": "application/json"}

    def _verifier(self, reponse, attendus=(200,)) -> None:
        if reponse.status_code == 429:
            # Limitation de débit de la gateway : attendue au-delà de 50 req/s.
            reponse.request_meta["name"] += " [limitée 429]"
            reponse.success()
        elif reponse.status_code in attendus:
            reponse.success()
        else:
            reponse.failure(f"HTTP {reponse.status_code} : {reponse.text[:120]}")

    @task(6)
    def chercher_produits(self) -> None:
        requete = {
            "query": "query($q: String!) { searchProducts(text: $q, limit: 12) "
                     "{ items { productId name priceCents } } }",
            "variables": {"q": random.choice(RECHERCHES)},
        }
        with self.client.post("/graphql", json=requete, headers=self._entetes(JETON_LECTURE),
                               name="POST /graphql searchProducts", catch_response=True) as r:
            if r.status_code == 200 and r.json().get("errors"):
                r.failure(f"GraphQL : {r.json()['errors'][0].get('message', '')[:120]}")
            else:
                self._verifier(r)

    @task(3)
    def disponibilite(self) -> None:
        produit = random.randint(1, 300)
        with self.client.get(f"/v1/inventory/{produit}", headers=self._entetes(JETON_LECTURE),
                             name="GET /v1/inventory/{id}", catch_response=True) as r:
            self._verifier(r, (200, 404))

    @task(2)
    def commandes_recentes(self) -> None:
        with self.client.get("/v1/orders?limit=20", headers=self._entetes(JETON_LECTURE),
                             name="GET /v1/orders", catch_response=True) as r:
            self._verifier(r)

    @task(2)
    def chiffres_du_jour(self) -> None:
        with self.client.get("/api/v1/dashboard/summary", headers=self._entetes(JETON_LECTURE),
                             name="GET /api/v1/dashboard/summary", catch_response=True) as r:
            # 503 = relevé pas encore publié : une information, pas une panne.
            self._verifier(r, (200, 503))

    @task(1)
    def commander(self) -> None:
        corps = {
            "customerRef": f"CUS-{random.randint(1, 20000):07d}",
            "items": [{"productId": random.choice(PRODUITS), "quantity": 1}],
        }
        entetes = {**self._entetes(JETON_ECRITURE), "Idempotency-Key": f"charge-{uuid.uuid4()}"}
        with self.client.post("/v1/orders", json=corps, headers=entetes,
                              name="POST /v1/orders (saga)", catch_response=True) as r:
            # 201 payée, 402 paiement refusé (règle métier), 409 rupture : la saga
            # a répondu, ce ne sont pas des pannes.
            self._verifier(r, (201, 402, 409))
