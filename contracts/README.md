# `contracts/` — les contrats, écrits AVANT le code

Exigence du sujet (consigne n°11) : **API documentées, contract-first, versionnées `/v1`**.
Le contrat est la source de vérité partagée par le service qui l'expose, la page Swagger, le dashboard
et les tests. **On écrit (ou on met à jour) le contrat d'abord, le code s'y conforme ensuite.**

| Dossier | Contenu | Format |
|---|---|---|
| [`openapi/`](openapi) | APIs REST : commandes, stock, paiement, auth/admin, dashboard | OpenAPI 3.1 (`.yaml`) |
| [`graphql/`](graphql) | API du catalogue produits | schéma GraphQL (`.graphql`) |
| [`events/`](events) | Messages Kafka | JSON Schema (`.json`) |

Rien ici n'est exécuté ni conteneurisé : ce sont des fichiers de spécification. Les programmes qui servent
ces APIs sont dans [`../services/`](../services) et [`../data/`](../data).

## Règles communes

- Versionnées : `/v1/...` ; un changement incompatible crée `/v2`.
- `securitySchemes` JWT sur **toutes** les routes : **401** si jeton absent ou invalide (vérifié par la
  gateway, [`../gateway/`](../gateway)), **403** si le rôle est insuffisant (revérifié dans chaque service,
  y compris par requête et par mutation GraphQL).
- Montants **en centimes** (entiers), dates ISO 8601 avec fuseau.
- Aucune donnée sensible dans les réponses ni dans les événements : email client remplacé par un code,
  carte réduite à `card_last4`, rien de sensible dans le JWT.
- Matrice complète des rôles : section « Auth et rôles (RBAC) » du [README principal](../README.md).

> Attention aux noms : le service **stock-service** possède le schéma PostgreSQL `inventory` et ses routes
> `/v1/inventory` ; le service **payment-service** possède le schéma `payments` et ses routes `/v1/payments`.
> Les schémas et rôles SQL n'ont pas été renommés.
