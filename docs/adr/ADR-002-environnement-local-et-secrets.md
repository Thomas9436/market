# ADR-002 — Environnement 100 % local (Docker Compose) et gestion des secrets

| | |
|---|---|
| **Statut** | Acceptée — 23/10/2026 |
| **Volet** | 3 · Plateforme & API (transverse) |

## Contexte

Le projet doit être **testable et présentable en local**, sans rien déployer, et **démarrer avec une seule
commande**. Aucun mot de passe ne doit se trouver dans le dépôt. La plateforme finale comptera une quinzaine
de conteneurs (PostgreSQL, MongoDB, Kafka, Spark, MinIO, Keycloak, Traefik, services, Prometheus, Grafana…)
qui doivent tourner sur un ordinateur portable d'étudiant (16 Go de RAM).

## Options

| Option | Points forts | Points faibles |
|---|---|---|
| **Docker Compose** | Un seul fichier, une seule commande, `depends_on` + healthchecks, faible surcoût mémoire, connu de tout le jury | Pas d'auto-scaling ni d'auto-réparation multi-machine |
| Kubernetes local (kind, minikube, k3d) | Proche de la production, montée en charge, `HorizontalPodAutoscaler` | +2 à 4 Go de RAM, démarrage long, YAML ×5, plus de risques le jour de la soutenance |
| Installation native | Aucun conteneur | Non reproductible d'un poste à l'autre |

Secrets :

| Option | Points forts | Points faibles |
|---|---|---|
| **`secrets/SECRETS.md` (ignoré par Git) → `.env`** | Lisible par un humain (tableau), source unique, généré automatiquement avec des mots de passe aléatoires, lu nativement par Compose, Python et Spring | Fichier en clair sur le disque du développeur |
| HashiCorp Vault | Rotation, audit, chiffrement | Un service de plus à opérer, surdimensionné pour un prototype local |
| Docker secrets (Swarm) | Fichiers montés en mémoire | Nécessite Swarm ; tous les outils ne savent pas les lire |

## Décision

- **Docker Compose** pour tout l'environnement ; Kubernetes est présenté comme la cible de production dans le
  dossier technique (le découpage en conteneurs sans état + healthchecks rend la migration directe).
- **Secrets** : `secrets/SECRETS.md` est la seule source. `python market.py secrets` le crée depuis le modèle
  versionné `SECRETS.example.md` avec des mots de passe aléatoires de 24 caractères ; `python market.py env`
  le convertit en `.env`. Les deux fichiers sont dans `.gitignore`. Le batch lit `.env` comme les
  autres conteneurs (il était prévu en Java Spring à la rédaction de cet ADR ; il est en PySpark
  depuis [ADR-010](ADR-010-pyspark-pour-le-batch.md)) : aucun mot de passe dans le code ni dans
  `application.yml`.
- Ports exposés sur `127.0.0.1` uniquement : rien n'est accessible depuis le réseau local.

## Conséquences

- Démarrage reproductible : `python market.py up` (Windows, macOS, Linux) ou `make up`.
- En CI, des secrets éphémères sont générés à chaque exécution : la CI prouve qu'aucun secret n'est requis
  dans le dépôt.
- Les rôles PostgreSQL sont créés au **premier** démarrage du volume : changer un mot de passe demande
  `python market.py reset` (documenté dans le README).
- Plan B production : remplacer la lecture de `.env` par Vault ou un gestionnaire de secrets cloud, sans
  changer le code des services (ils ne lisent que des variables d'environnement).
