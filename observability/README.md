# `observability/` — métriques, tableaux de bord et traces (volet 3)

Alimente l'onglet 5 « Observabilité » du dashboard : latence, erreurs/débit, statut OK/dégradé de chaque service.

| Dossier | Conteneur | État | Contenu |
|---|---|---|---|
| [`prometheus/`](prometheus) | `market-prometheus` | ✅ | 11 cibles (`/metrics` des 6 services, gateway, Kafka, collecteur, traces) et 10 règles d'alerte |
| [`grafana/`](grafana) | `market-grafana` | ✅ | Trois sources de données et 3 tableaux de bord **provisionnés** : rien à recréer avant la démo |
| [`otel-collector/`](otel-collector) | `market-otel-collector` | ✅ | Point d'entrée unique des traces ; en tire aussi des métriques (`spanmetrics`) |
| [`tempo/`](tempo) | `market-tempo` | ✅ | Stockage des traces, 48 h, lu par Grafana (aucun port publié) |

Les deux premiers démarrent avec `python market.py up` ([ADR-007](../docs/adr/ADR-007-observabilite-prometheus-grafana.md)) :

```bash
python market.py observability            # 11 cibles, 10 règles, chiffres du moment
python market.py observability --alerte   # coupe un service et attend le déclenchement réel
python market.py observability --traces   # passe une commande et retrouve sa trace dans Tempo
```

Grafana : <http://localhost:3010> · Prometheus : <http://localhost:9090> (tous deux sur `127.0.0.1`
uniquement, ils ne passent pas par la gateway).

Le **flux Kafka** est suivi par un `kafka-exporter` en lecture seule : débit par topic et décalage
des groupes de consommateurs. Une limite à connaître pour la soutenance : les jobs **Spark
Structured Streaming n'y apparaissent pas**, puisqu'ils gardent leurs offsets dans leur checkpoint
plutôt qu'au broker (c'est ce qui leur donne la reprise sans doublon, ADR-012). Leur retard
d'ingestion est imprimé par le job lui-même (`python market.py stream-stock`).

La **fraîcheur des relevés** est mesurée à part : le BFF publie
`market_releve_age_seconds{releve="..."}`, l'âge du fichier qu'il vient de servir d'après son
`generated_at`. Sans elle, un job de flux arrêté passerait inaperçu — aucune requête n'échoue,
l'API sert simplement un vieux relevé. Les règles `ReleveDeFluxPerime` (> 1 h) et
`ReleveBatchPerime` (> 24 h) la surveillent, et les onglets affichent la même information en
pastille à côté de chaque chiffre.

Chaque service expose `/health` et `/metrics` et propage le contexte de trace ; les logs sont structurés
(JSON) et les WARN/ERROR ainsi que les refus 401/403 vont aussi dans la table `ops.app_logs`.

- **Étape du projet :** 7 (voir le README principal, section « Où en est le projet »)
