# Démo — aide-mémoire

Ce qu'il faut lancer, dans quel ordre, et ce qu'il faut montrer. Chaque démo a son **plan B** : la
preuve déjà générée dans `docs/evidence/`, à ouvrir si une commande échoue en direct.

## Avant de passer (30 min avant)

1. **Libérer la machine** : arrêter tout ce qui n'est pas Market (autres projets Docker, VM). Sous
   charge, une commande met 1 à 2 min à apparaître dans le dashboard au lieu de quelques secondes.
2. **Base propre** — efface les commandes laissées par les démos précédentes :

   ```bash
   python market.py reset
   ```

3. **Batch du lac** — produit le socle des chiffres du jour et les relevés batch (environ 10-15 min) :

   ```bash
   python market.py lake-run
   ```

4. **Flux temps réel** — démarrés par `up` ; vérifier qu'ils tournent depuis au moins 5 min :

   ```bash
   python market.py live --etat
   ```

5. **Ouvrir les onglets** : boutique <http://localhost:3000>, Grafana <http://localhost:3010>
   (tableau de bord « Market — santé des services »), Traefik <http://localhost:8090/dashboard/>.
6. **Se connecter** sur la boutique avec le compte `admin` (mot de passe dans `secrets/SECRETS.md`).

Contrôle rapide : `python market.py demo` — 15 vérifications (conteneurs, flux, fraîcheur des
relevés, rapprochement avec PostgreSQL, retard Kafka, outbox, Prometheus, alertes), tout doit être
vert ; `python market.py demo --reparer` relance ce qui peut l'être. `python market.py verify` doit
afficher 28 `PASS`.

## Déroulé

| # | Volet | Commande / geste | Ce qu'on montre | Plan B |
|---|---|---|---|---|
| 1 | tous | boutique → panier → commande | Parcours client complet ; la commande apparaît dans **Mon compte** avec son avancement | `ci/tests/ui/captures/` |
| 2 | 4 | onglet **Vue d'ensemble** | Pastille `temps réel` ; **Commandes payées** monte de 1 sans recharger (≈ 15 s à 1 min) ; ligne « ✓ Rapproché de PostgreSQL » | `stream_orders_overview.txt` + ADR-016 |
| 3 | 3 | se connecter `analyst` puis ouvrir `/dashboard/observabilite` | **403** rendu par le service, pas un onglet grisé | `python market.py rbac-demo` → `rbac_dashboard.txt` |
| 4 | 3 | `python market.py circuit` | Paiement arrêté : 3 échecs (≈ 5 s), puis **circuit ouvert** et refus en ≈ 250 ms ; stock inchangé ; refermeture au redémarrage | `circuit_breaker.txt` |
| 5 | 3 | `python market.py bulkhead` | 10 commandes payées, 10 refusées tout de suite ; panneau Grafana *Bulkhead* | `bulkhead.txt` |
| 6 | 3 | `python market.py debit` | ≈ 45 réponses **429** de la gateway ; panneau Grafana *Limitation de débit* | `rate_limit.txt` |
| 7 | 3 | `python market.py charge` | p50 / p95 / p99, 0 échec, par la gateway | `load_test.txt` |
| 8 | 4 | `python market.py live --coupure` | Flux tué (SIGKILL), commande passée pendant la coupure, reprise au **checkpoint** sans perte ni doublon | `checkpoint_coupure.txt` |
| 9 | 4 | `python market.py clics` puis onglet Vue d'ensemble | Panier abandonné (fenêtre de session) ; `python market.py fraude` pour le pic de fraude | `stream_clics_usecases.txt`, `pic_de_fraude.txt` |
| 10 | 2 | `python market.py time-travel` | Nouvelle version Delta, lecture `versionAsOf` de la version d'avant | `time_travel_delta.txt` |
| 11 | 2 | `python market.py catalog` | Catalogue de données : origine, responsable, fraîcheur **mesurée** | `data_catalog.txt` |
| 12 | 1 | `python market.py explain` | Index : `EXPLAIN` avant / après | `explain_demo.txt` |
| 13 | 1 | `python market.py restore-test` | Sauvegarde puis restauration **testée** (PostgreSQL et MongoDB) | `restore_test.txt` |
| 14 | 3 | Grafana → Explore → Tempo | Une trace complète gateway → orders → stock → paiement | `python market.py observability --traces` |
| 15 | 3, 4 | `python market.py trafic [--rythme 1] [--duree 3m]` | Commandes **réelles** en continu par la gateway (15 % refusées > 200 €) : chiffres du jour, commandes par heure et courbes de l'onglet Observabilité bougent seuls | `ci/tests/ui/captures/` |
| 16 | 2 | onglet **Vue d'ensemble** → « Ventes des 30 derniers jours » | Courbe du CA par jour (survol), évolution vs 30 jours précédents, top 10 produits, entrepôts, canaux — publié par `sales_history.py` | `lake-run` puis `GET /api/v1/dashboard/sales-history` |
| 17 | 1, 4 | alerte → **Ajuster →** → Logistique → **+50** | `PUT /v1/inventory` avec `If-Match` (412 si la ligne a changé), mouvement publié sur Kafka ; en `analyst`, **403 du Stock** sous le formulaire | `npx playwright test -g "ajustement du stock"` (`ci/tests/ui/`) |
| 18 | 3 | onglet **Observabilité** → « Les dernières minutes » | Débit, p95, réponses de Traefik (2xx/4xx/429/5xx), bulkhead et état des circuits, sur 15/30/60 min ; « Ouvrir dans Grafana » | `GET /api/v1/dashboard/services/timeseries` |

Les démos 4 à 7, 15 et 17 modifient la base (**vraies commandes**, réassorts) : elles comptent dans les chiffres du jour. C'est
attendu ; refaire `python market.py reset` avant une nouvelle répétition.

## Si quelque chose casse

- **Un onglet reste sur « batch »** : le flux n'a pas encore publié. `python market.py live --etat`,
  puis attendre une minute.
- **Écart avec PostgreSQL affiché** : une commande a été écrite hors du parcours normal (test lancé
  sur la base de démo). Les tests d'intégration passent par `python market.py test-integration`, qui
  travaille sur une copie ; `reset` efface l'écart.
- **Un service ne répond pas** : `python market.py status`, puis `docker compose up -d <service>`.
