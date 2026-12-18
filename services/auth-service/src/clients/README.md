# `clients/` — appels sortants

**Ce service n'appelle aucun autre service** : c'est une brique terminale de la saga.
Le Stock est *appelé* par `orders-service` (réservation, compensation) et par
`catalog-service` (création de la ligne de stock d'un produit), mais il ne déclenche aucun appel sortant.

Le dossier est conservé parce que l'architecture interne du projet est imposée, et pour que l'ajout d'un
appel sortant ait un emplacement évident. Si cela arrive, le client devra embarquer, comme dans
`orders-service` : **timeout**, **retry** (backoff + jitter, uniquement sur des opérations idempotentes),
**circuit breaker** (`opossum`) et **bulkhead** (limite de concurrence par service appelé).
