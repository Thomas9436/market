# Tests de charge

Un pic d'activité joué par **Locust**, par la **gateway** (seule porte d'entrée), avec de vrais
jetons : on mesure ce que verrait un client, limitation de débit et contrôle des droits compris.

```bash
python market.py charge                                  # 20 utilisateurs, 60 s
python market.py charge --utilisateurs 60 --duree 120s   # pic plus fort
```

- `locustfile.py` — le mélange de requêtes, du plus fréquent au plus rare : recherche dans le
  catalogue (GraphQL), disponibilité d'un produit, commandes récentes, chiffres du jour, et
  **vraies commandes** (`POST /v1/orders`, saga complète, `Idempotency-Key` unique).
- Le conteneur `load-test` (profil Compose `charge`) n'est lancé qu'à la demande. Les jetons
  (`admin`, `analyst`) sont obtenus par `market.py` et passés par l'environnement : **aucun mot de
  passe** dans ce dossier.
- Résultat : tableau Locust (débit, p50/p95/p99 par route, erreurs) + verdict, écrits dans
  `docs/evidence/load_test.txt`.

Lecture des codes : `201`/`402`/`409` sur une commande sont des réponses de la saga (payée, paiement
refusé, rupture), pas des pannes. Un `429` est la **limitation de débit** de la gateway (50 req/s,
rafale 100) : il est compté à part, sous un nom suffixé `[limitée 429]`. Un `503` (circuit ouvert,
bulkhead plein) reste une **erreur**.

Les commandes passées par le test sont réelles : elles apparaissent dans PostgreSQL, dans Kafka et
dans les chiffres du jour. Avant la soutenance, `python market.py reset` repart d'une base propre.

## Circuit breaker

Le circuit breaker n'a pas besoin de charge pour s'ouvrir : `python market.py circuit` arrête
`payment-service`, passe six commandes et montre le circuit **ouvert** (refus en quelques
centaines de ms, sans appel au paiement), puis **refermé** après le redémarrage →
`docs/evidence/circuit_breaker.txt`. Réglages : `CIRCUIT_*`, `HTTP_*` dans
`services/orders-service/src/config/env.ts`.
