# Grafana — les écrans d'exploitation

Deux tableaux de bord **provisionnés** : rien à recréer avant la démonstration, et une modification
faite à l'écran ne survit pas au redémarrage (`allowUiUpdates: false`) — le dépôt reste la source de
vérité ([ADR-007](../../docs/adr/ADR-007-observabilite-prometheus-grafana.md)).

- **Technologie :** Grafana 11.6 (conteneur `market-grafana`, `http://localhost:3010`)
- **Identifiants :** `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD` dans `secrets/SECRETS.md`
  (compte anonyme et inscription désactivés)
- **Étape du projet :** 7

| Fichier | Rôle |
|---|---|
| [`provisioning/datasources/datasources.yml`](provisioning/datasources/datasources.yml) | Prometheus + PostgreSQL (schéma `ops`, rôle `grafana_reader`) |
| [`provisioning/dashboards/dashboards.yml`](provisioning/dashboards/dashboards.yml) | Charge le dossier `dashboards/` dans le dossier Grafana « Market » |
| [`dashboards/market-services.json`](dashboards/market-services.json) | **Santé des services** : joignabilité, débit, erreurs 5xx, p95 par service et par routeur, refus 401/403, circuits |
| [`dashboards/market-temps-reel.json`](dashboards/market-temps-reel.json) | **Temps réel (volet 4)** : outbox en attente, événements publiés, échecs, durée d'un tour de relais, issues de la saga |

Aucun mot de passe n'est écrit dans ces fichiers : le provisioning lit les variables d'environnement
du conteneur, elles-mêmes issues de `.env`.

## La source PostgreSQL ne voit que `ops`

Le rôle `grafana_reader` n'a de droits que sur le schéma `ops` (journal applicatif). Grafana peut donc
afficher les refus 401/403 et l'activité, et **aucune donnée métier** : c'est le même principe de
moindre privilège que pour les services.

## Modifier un tableau de bord

Éditez le JSON du dépôt (ou exportez depuis l'interface, puis remplacez le fichier) et relancez
`docker compose up -d grafana`. Une modification faite seulement à l'écran sera perdue — c'est voulu.
