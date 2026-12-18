# ADR-007 — Observabilité : Prometheus collecte, OpenTelemetry trace, Grafana affiche, tout est provisionné

- **Statut :** acceptée
- **Date :** 2026-12-08 (complétée le 2026-12-08 : traces OpenTelemetry et suivi du flux Kafka)
- **Volet :** 3 (plateforme et API), avec un pied dans le volet 4 (suivi du flux)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-005](ADR-005-traefik-gateway.md) (la gateway expose ses propres métriques),
  [ADR-008](ADR-008-nodejs-services.md) (les services exposent `/metrics`),
  [ADR-012](ADR-012-stock-temps-reel-watermark.md) (métriques du flux temps réel)

## Contexte

Le sujet demande un onglet **Observabilité** qui montre, pour chaque service, sa latence, son taux
d'erreurs, son débit et son statut OK / dégradé — et des **alertes**. Le jury vérifiera que ces chiffres
viennent de la plateforme, pas d'un écran peint.

Le matériau existe déjà : chaque microservice expose `/metrics` au format Prometheus
(`src/config/metrics.ts` : durée des requêtes, issues de la saga, appels sortants, état des circuits
breakers, refus 401/403, relais de l'outbox), et Traefik publie les siennes sur une entrée dédiée. Il
manquait de quoi les **collecter, conserver et montrer**.

Deuxième contrainte, celle qui a décidé de la forme : une démonstration ne doit demander **aucun
clic de préparation**. Un Grafana où l'on recrée une source de données et trois graphiques devant le
jury est un Grafana qui échoue.

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| **Prometheus + Grafana, entièrement provisionnés par fichiers** (retenue) | Standard du marché, déjà parlé par les services ; cibles, sources de données, tableaux de bord et règles d'alerte sont **versionnés** : `docker compose up` suffit, et une modification faite à l'écran ne survit pas (la source de vérité est le dépôt) | Deux conteneurs de plus ; le JSON des tableaux de bord est verbeux à relire |
| Grafana configuré à la main, sauvegardé dans son volume | Rapide à bricoler | Rien n'est versionné : perdu au premier `reset`, impossible à relire en revue, et le voisin ne l'a pas |
| Métriques lues directement par le dashboard (`/metrics` agrégés par le BFF) | Pas d'outil supplémentaire | Il faudrait réécrire ce que Prometheus fait déjà (séries temporelles, fenêtres, quantiles, règles) ; et sans historique, « dégradé depuis 5 minutes » n'a plus de sens |
| Pile ELK / Loki pour tout | Logs et métriques au même endroit | Hors sujet ici : le besoin exprimé est métrique, et les logs partent déjà en JSON et dans `ops.app_logs` |

## Décision

**Prometheus 3.1 + Grafana 11.6**, ajoutés à `docker-compose.yml` et démarrés par
`python market.py up`, configurés uniquement par des fichiers de
[`observability/`](../../observability/README.md) :

- **11 cibles** déclarées dans `prometheus/prometheus.yml` : les 5 services Node, le BFF Python, la
  gateway, Prometheus lui-même, l'exportateur Kafka, le collecteur OpenTelemetry et les métriques
  qu'il tire des traces. Les cibles sont des **noms de conteneurs** sur `market-net` : les
  `/metrics` ne sont jamais routés par la gateway ni publiés sur la machine.
- **10 règles d'alerte** dans `prometheus/rules/market.yml` : service injoignable, taux d'erreurs 5xx,
  latence p95, circuit ouvert, outbox en retard, échec de publication Kafka, consommateur Kafka en
  retard, partition sans chef préféré, **relevé de flux périmé** et **relevé batch périmé**. Chaque
  règle porte une `description` qui dit **quoi regarder ensuite**.
- Les deux dernières règles s'appuient sur la jauge **`market_releve_age_seconds`** publiée par le
  BFF : un job Spark arrêté ne provoque **aucune erreur HTTP**, l'API continue de servir le dernier
  relevé publié. Sans mesure de l'âge du relevé, un écran de « chiffres du jour » peut montrer
  tranquillement les chiffres de la semaine dernière. Les onglets affichent la même fraîcheur en
  pastille, pour que la panne se voie à l'écran et pas seulement dans Prometheus.
- **3 tableaux de bord provisionnés** : « santé des services » (volet 3), « temps réel » (volet 4) et
  « traces et flux Kafka », avec `allowUiUpdates: false`.
- **Trois sources de données** : Prometheus, Tempo (traces), et PostgreSQL **en lecture seule du
  schéma `ops`** avec le rôle `grafana_reader` — Grafana peut montrer les refus 401/403 journalisés sans voir une seule
  donnée métier.
- Le **BFF Python expose désormais `/metrics`** avec les **mêmes noms de métriques** que les services
  Node (`http_request_duration_seconds`, `auth_denied_total`). Une requête Grafana écrite une fois
  couvre donc les six services, quel que soit le langage.

Les identifiants Grafana viennent de `secrets/SECRETS.md` → `.env` (`GRAFANA_ADMIN_*`), le compte
anonyme et l'inscription sont désactivés, et les ports (9090, 3010) sont liés à `127.0.0.1`.

### Les traces : un collecteur devant, Tempo derrière

Les six services n'écrivent **jamais** dans Tempo. Ils parlent OTLP/HTTP à un **collecteur
OpenTelemetry**, seul à connaître le stockage :

```
navigateur ─► gateway (Traefik, démarre la trace, pose `traceparent`)
                 └─► orders-service ─► catalog-service · stock-service · payment-service
                 └─► dashboard-api ─► MinIO
                          tous ──OTLP──► otel-collector ──► Tempo ──► Grafana
                                              └── spanmetrics ──► Prometheus
```

Trois décisions à l'intérieur de ce schéma :

1. **La trace commence à la gateway, pas dans un service.** Traefik 3 sait émettre des spans et poser
   l'en-tête `traceparent` ; sans cela, chaque service produirait une trace isolée et on ne pourrait
   pas répondre à « où est passée la seconde de cette requête ? ». Échantillonnage à 100 % : sur une
   plateforme de démonstration, on veut retrouver **la** requête montrée au jury.
2. **Un collecteur, pas un export direct vers Tempo.** Changer de stockage (Jaeger, un service
   hébergé) devient un changement d'un fichier, pas de six services. Le collecteur porte aussi le
   garde-fou mémoire : un pic de trafic lui fait refuser des lots au lieu de faire tomber les
   services.
3. **Les traces produisent des métriques** (connecteur `spanmetrics`) : nombre d'appels et durée par
   service et par opération, collectés par Prometheus. C'est ce qui donne la latence des appels
   **de service à service**, que les `/metrics` d'entrée de chaque service ne voient pas.

### Le suivi du flux Kafka

Un `kafka-exporter` en lecture seule publie la position de chaque partition et le décalage des
groupes de consommateurs. Le débit (messages/s) se lit comme la progression de
`kafka_topic_partition_current_offset`.

**Limite à connaître pour la soutenance, et assumée :** les jobs **Spark Structured Streaming
n'apparaissent pas** dans `kafka_consumergroup_lag`. Spark gère ses offsets dans son checkpoint et ne
les publie pas au broker — c'est précisément ce qui lui donne sa reprise sans doublon (ADR-012). Le
retard du flux est donc mesuré **par le job lui-même**, qui compare sa position à la fin du topic et
l'imprime (`python market.py stream-stock`). Mettre ce retard en série temporelle demanderait un
Pushgateway : brique supplémentaire non retenue pour l'instant.

## Conséquences

**Ce que cela apporte**

- `python market.py observability` est une preuve reproductible : 11 cibles collectées, 10 règles
  chargées, et les chiffres du moment → `docs/evidence/observabilite.txt`.
- `python market.py observability --traces` passe une **vraie commande** par la gateway, retrouve sa
  trace dans Tempo et affiche les services traversés et les opérations les plus longues. La commande
  **échoue si la trace ne traverse qu'un seul service** : une propagation de contexte cassée ne peut
  pas passer inaperçue.
- `python market.py observability --alerte` **coupe un service et attend que l'alerte se déclenche
  réellement** (inactive → pending → firing en ~90 s), puis le relance. Une règle jamais vue se
  déclencher ne prouve rien.
- L'onglet Observabilité du futur dashboard n'aura pas à calculer : il lira les mêmes séries.

**Ce que cela coûte**

- Deux conteneurs (~250 Mo de mémoire) et deux volumes ; rétention volontairement courte (7 jours).
- Trois conteneurs de plus (Tempo, collecteur, exportateur Kafka), ~900 Mo de mémoire pour toute la
  chaîne d'observabilité. Sur un portable qui fait déjà tourner Kafka, Spark et six services, c'est
  sensible : `OTEL_ENABLED=false` dans `.env` les neutralise sans rebuild.
- Les traces sont gardées **48 h** et l'échantillonnage est total : en production, il faudrait
  échantillonner (par exemple garder toutes les erreurs et 1 % du reste) sous peine de payer le
  stockage de traces que personne ne lira.
- Le retard des jobs Spark reste **hors** de Prometheus (voir ci-dessus) : il est imprimé par le job.

**Plan B**

Si Grafana ne démarre pas pendant la soutenance, Prometheus répond seul sur
`http://localhost:9090` (ses propres pages de requêtes et d'alertes suffisent), et la sortie de
`python market.py observability` est conservée dans `docs/evidence/`.
