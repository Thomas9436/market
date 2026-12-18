# `ui/` — application Market (5 onglets)

Version **améliorée** de la maquette fournie (`market-dashboard-reactif.html`), pas une copie.

Les 5 onglets : Vue d'ensemble · Commandes · Catalogue · Logistique · Observabilité.
Connexion par `auth-service` (`POST /v1/auth/login`, jeton dans un cookie `httpOnly`) ; **les onglets et les boutons affichés dépendent du rôle connecté**, et le serveur
revérifie toujours (401 / 403) : l'interface ne fait jamais autorité.

**Règle d'architecture imposée : l'interface appelle UNIQUEMENT la gateway**
([`../gateway/`](../gateway)) — jamais un microservice en direct. Elle consomme principalement
l'API du BFF [`data/dashboard-api/`](../data/dashboard-api), dont le contrat est dans
[`../contracts/openapi/`](../contracts/openapi) (`dashboard.v1.yaml`).

Tout ce qui s'affiche vient des vraies bases, API et flux Kafka — **aucun chiffre écrit à la main**.

- **Technologie :** à confirmer avec le prof (HTML/JS ou React)
- **Étape du projet :** 8 (voir le README principal, section « Où en est le projet »)

## Deux interfaces, deux sous-dossiers

| Dossier | Interface | Pour qui | État |
|---|---|---|---|
| [`shop/`](shop/README.md) | **Site e-commerce** | les clients de Market | 🟡 socle + catalogue ([ADR-009](../docs/adr/ADR-009-site-ecommerce-nextjs.md)) |
| `dashboard/` | **Dashboard data** (5 onglets) | l'équipe Market (5 rôles) | ⏳ à faire |

Le site e-commerce est un **BFF Next.js** : le navigateur ne détient aucun jeton, c'est le serveur
Next qui appelle la gateway avec le compte technique `svc-shop`. Raison : **aucun rôle « client »
n'existe** dans le projet, et `POST /v1/orders` exige `admin` ou `service_account`. Détail et
questions ouvertes dans [ADR-009](../docs/adr/ADR-009-site-ecommerce-nextjs.md).

> `dashboard/` reste à créer. L'emplacement des deux interfaces est à confirmer avec le professeur
> (question ouverte n° 3 du [CLAUDE.md](../CLAUDE.md)).
