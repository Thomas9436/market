# Plan de la soutenance (20 à 30 minutes)

Fil rouge, le même que la démo : **« on suit une commande, du clic du client jusqu'au tableau de
bord »**. Chaque partie répond à une question que le jury se pose, et finit par une preuve.

> Premier jet : **à adapter à la taille de l'équipe** (question ouverte n° 2 de `CLAUDE.md`) et au
> temps exact accordé. Les durées supposent 25 minutes + questions.

| # | Durée | Partie | Ce qu'on montre | Ce que le jury doit retenir |
|---|---|---|---|---|
| 1 | 1 min | **Le besoin** | Market, ses 5 onglets, la règle du sujet : *rien d'écrit à la main* | On a construit une plateforme, pas des maquettes |
| 2 | 3 min | **L'architecture** | Un schéma : boutique → Traefik → 5 services → PostgreSQL / MongoDB → outbox → Kafka → Spark → Lakehouse → BFF → écrans ; Prometheus/Grafana/Tempo autour | Chaque brique a une raison (une ADR) ; tout démarre par `python market.py up` |
| 3 | 10 min | **La démo** | Script [demo-10min.md](demo-10min.md) | Ça marche, en vrai, et ça tient quand on le casse |
| 4 | 2 min | **Volet 1 — stockage** | Un schéma + un rôle par service ; `EXPLAIN` avant/après (~11 ms → ~0,4 ms) ; restauration testée | Cohérence d'abord (CAP), et on l'a prouvé |
| 5 | 2 min | **Volet 2 — Lakehouse** | Les 4 zones et leurs contrôles ; courriel pseudonymisé dès `staging` ; catalogue et time-travel (onglet Logistique) | Des règles exécutées, pas des intentions |
| 6 | 2 min | **Volet 3 — plateforme** | Contract-first (le BFF refuse de démarrer hors contrat) ; résilience : circuit, bulkhead, 429 ; charge p95 470 ms / p99 630 ms | Les pannes sont prévues et mesurées |
| 7 | 2 min | **Volet 4 — temps réel** | Outbox, watermark, dédup `event_id`, checkpoint ; 4 cas d'usage ; rapprochement avec PostgreSQL | « Exactly-once » expliqué honnêtement : au moins une fois + idempotence |
| 8 | 1 min | **Qualité du projet** | Tests à chaque commit, 158 tests de bout en bout, parcours Playwright par rôle, répétition automatique de la démo | Chaque exigence a une preuve rejouable (`docs/evidence/`) |
| 9 | 1 min | **Écarts assumés et suite** | PySpark plutôt que Spring Batch, pas de Keycloak, RabbitMQ non fait ; cible Kubernetes | On sait ce qu'on n'a pas fait, et pourquoi |
| 10 | — | **Questions** | [questions-jury.md](questions-jury.md) | — |

## Diapositives à préparer

1. Titre + équipe.
2. Le besoin en une phrase et les 5 onglets (capture de la Vue d'ensemble).
3. **Schéma d'architecture** (le seul schéma dense : on le laisse affiché pendant la démo si possible).
4. Transition vers la démo.
5. à 8. Une diapo par volet : **une** capture ou un chiffre, **une** phrase, la commande de preuve.
9. Qualité et preuves : le tableau « Tests et preuves pour le jury » du README, résumé.
10. Écarts et suite.

Captures prêtes à l'emploi : `python market.py ui` (tous les écrans, par rôle) et
`python market.py demo --repetition` (les écrans de la démo) écrivent dans `ci/tests/ui/captures/`.

## Avant la soutenance

```bash
python market.py reset
python market.py lake-run
python market.py time-travel      # on ne montre que la sortie pendant la démo
python market.py demo             # tout doit être vert
```

Plan B : si une démo rate, ne pas déboguer en direct ; ouvrir le fichier correspondant de
`docs/evidence/` (tableau de [demo.md](demo.md)).
