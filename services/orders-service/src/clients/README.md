# `clients/` — appels sortants de la saga

| Fichier | Appelle | Particularité |
|---|---|---|
| `httpClient.ts` | — | Socle commun : timeout, retry (backoff + jitter), **circuit breaker** (opossum), **bulkhead** |
| `authClient.ts` | `auth-service` | Jeton technique `client_credentials`, mis en cache jusqu'à 30 s avant expiration |
| `catalogClient.ts` | — ou `catalog-service` | Deux implémentations : `stub` (lit `data/seed/catalog_products.json`) et `graphql`, choisies par `CATALOG_MODE` |
| `stockClient.ts` | `stock-service` | Réservation et compensation (`release`) |
| `paymentClient.ts` | `payment-service` | Clé d'idempotence **dérivée de la commande** : un rejeu ne débite jamais deux fois |

**Le retry n'est autorisé que sur des opérations idempotentes** (`idempotent: true`). Rejouer un appel non
idempotent créerait un doublon ; ici, réservation, compensation et paiement le sont tous par construction
(contrainte `UNIQUE` côté Stock, `Idempotency-Key` côté Paiement).

Un **503 métier attendu** (par exemple 409 « stock insuffisant ») est déclaré dans `expectedStatuses` : il ne
compte ni comme échec pour le circuit, ni comme motif de retry.
