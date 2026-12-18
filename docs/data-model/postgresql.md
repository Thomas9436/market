# Modèle de données PostgreSQL

Un serveur PostgreSQL 16, une base `market`, **un schéma par service**. Les flèches pleines sont des clés
étrangères (dans un même schéma) ; les liens entre services (`product_id`, `order_id`, `warehouse_id`) sont
**logiques** : aucune contrainte SQL, le code les vérifie en appelant l'API du service propriétaire.

Les scripts de création sont dans [`data/postgres/init/`](../../data/postgres/init) et s'exécutent dans
l'ordre de leur numéro.

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph PG["PostgreSQL · base market"]
    direction TB
    O["schéma orders<br/>(svc_orders)"]
    I["schéma inventory<br/>(svc_inventory)"]
    P["schéma payments<br/>(svc_payments)"]
    A["schéma auth — bonus<br/>(svc_auth)"]
    L["schéma ops — bonus<br/>logs + purge"]
  end
  M[("MongoDB<br/>catalog.products")]
  O -. product_id .-> M
  I -. product_id .-> M
  O -. warehouse_id .-> I
  I -. order_id .-> O
  P -. order_id .-> O
```

## Schéma `orders` — service Commandes

```mermaid
erDiagram
  customers ||--o{ orders : "passe"
  orders ||--|{ order_items : "contient"
  orders ||--o{ order_status_history : "historise"
  orders ||--o| idempotency_keys : "dédoublonne"
  status_transitions }o--o{ order_status_history : "autorise"

  customers {
    bigint customer_id PK
    varchar customer_ref UK "CUS-0000001"
    citext email UK "PII"
    varchar first_name
    varchar last_name
    varchar city
    varchar region
    varchar segment "STANDARD, PREMIUM, VIP"
    timestamptz created_at
  }
  orders {
    bigint order_id PK
    timestamptz created_at PK "clé de partition (mois)"
    varchar order_ref "ORD-00010001 (colonne générée)"
    bigint customer_id FK
    enum status "PENDING … DELIVERED"
    enum channel "WEB, MOBILE_APP, MARKETPLACE"
    smallint item_count
    int total_cents "= somme des lignes"
    varchar failure_reason
  }
  order_items {
    bigint order_id PK,FK
    timestamptz order_created_at PK,FK "clé de partition"
    smallint line_no PK
    int product_id "lien logique -> MongoDB"
    varchar product_name_snapshot
    smallint warehouse_id "lien logique -> inventory"
    int quantity "1 à 99"
    int unit_price_cents
    int line_total_cents "colonne générée"
  }
  order_status_history {
    bigint history_id PK
    bigint order_id FK
    enum from_status
    enum to_status
    timestamptz changed_at
  }
  idempotency_keys {
    varchar idempotency_key PK
    char request_hash "SHA-256 du corps"
    bigint order_id FK
  }
  status_transitions {
    enum from_status PK
    enum to_status PK
  }
  outbox {
    uuid event_id PK
    bigint seq "ordre d_écriture, lu par le relais"
    bigint aggregate_id
    varchar event_type
    jsonb payload
    timestamptz published_at "NULL = à publier"
  }
```

Machine à états (table `status_transitions`, appliquée par trigger) :

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> STOCK_RESERVED : Stock a réservé
  PENDING --> CANCELLED
  STOCK_RESERVED --> PAID : paiement autorisé
  STOCK_RESERVED --> PAYMENT_FAILED : paiement refusé → stock rendu (compensation)
  STOCK_RESERVED --> CANCELLED
  PAID --> IN_PREPARATION
  PAID --> CANCELLED : remboursement + stock rendu
  IN_PREPARATION --> SHIPPED
  IN_PREPARATION --> CANCELLED
  SHIPPED --> DELIVERED
  DELIVERED --> [*]
  PAYMENT_FAILED --> [*]
  CANCELLED --> [*]
```

## Schéma `inventory` — service Stock

```mermaid
erDiagram
  warehouses ||--o{ stock : "stocke"
  stock ||--o{ reservations : "réservé par"
  stock ||--o{ stock_movements : "journalise"

  warehouses {
    smallint warehouse_id PK
    varchar code UK "WH-PAR-N"
    varchar name
    varchar region
    int capacity_units
    numeric alert_threshold_pct "90 par défaut"
  }
  stock {
    int product_id PK "lien logique -> MongoDB"
    smallint warehouse_id PK,FK
    int quantity "CHECK >= 0"
    int reserved "CHECK <= quantity"
    int available "colonne générée"
    int safety_stock
    int version "verrou optimiste"
  }
  reservations {
    uuid reservation_id PK
    bigint order_id "lien logique, UNIQUE avec produit+entrepôt"
    int product_id FK
    smallint warehouse_id FK
    int quantity
    enum status "RESERVED, RELEASED, CONSUMED"
    timestamptz expires_at
  }
  stock_movements {
    bigint movement_id PK
    int product_id FK
    smallint warehouse_id FK
    int delta "+ entrée / - sortie"
    enum reason "INITIAL_LOAD, RESTOCK, SALE, RETURN, ADJUSTMENT"
    timestamptz occurred_at "index BRIN"
  }
```

Vues : `v_warehouse_fill` (taux de remplissage = stock ÷ capacité, statut `SATURATION_PROCHE` au-dessus du
seuil), `v_product_availability` (stock agrégé par produit).

## Schéma `payments` — service Paiement

```mermaid
erDiagram
  payments {
    uuid payment_id PK
    bigint order_id "lien logique -> orders"
    int amount_cents "CHECK > 0"
    enum method "CARD, PAYPAL, APPLE_PAY, GIFT_CARD"
    enum status "PENDING, AUTHORIZED, REFUSED, REFUNDED"
    varchar failure_reason "obligatoire si REFUSED"
    varchar idempotency_key UK
    char card_last4 "jamais le numéro complet"
    numeric risk_score "0 à 1, antifraude"
  }
```

Règle de l'exemple : refus au-dessus de **200,00 €** (20 000 centimes).

## Schéma `auth` — bonus (RBAC)

```mermaid
erDiagram
  users ||--o{ user_roles : "a"
  roles ||--o{ user_roles : "attribué"
  users ||--o{ refresh_tokens : "possède"

  users {
    uuid user_id PK
    citext email UK
    varchar full_name
    text password_hash "bcrypt imposé par CHECK"
    boolean is_active
    smallint failed_logins
  }
  roles {
    smallint role_id PK
    varchar name UK "admin, catalog_manager, analyst, logistics, service_account"
  }
  user_roles {
    uuid user_id PK,FK
    smallint role_id PK,FK
    uuid granted_by FK
  }
  service_accounts {
    varchar client_id PK "svc-orders"
    text secret_hash
    text_array scopes
  }
  refresh_tokens {
    char token_hash PK
    uuid user_id FK
    timestamptz expires_at
    timestamptz revoked_at
  }
```

## Schéma `ops` — bonus (logs et purge)

| Objet | Rôle |
|---|---|
| `app_logs` (partitionnée par **jour**) | Logs applicatifs importants : niveau, événement, `trace_id` OpenTelemetry, utilisateur, chemin, code HTTP, durée |
| `v_access_denied` | Tous les refus 401/403 (exigence d'audit) |
| `purge_logs(n)` | Supprime les partitions de plus de *n* jours (`DROP`, instantané) et trace l'opération |
| `purge_history` | Historique des purges (qui, quand, combien) |

## Rôles PostgreSQL et droits

| Rôle | orders | inventory | payments | auth | ops | Limites |
|---|---|---|---|---|---|---|
| `svc_orders` | lecture/écriture | — | — | — | écrire des logs | 20 connexions, requête ≤ 5 s |
| `svc_inventory` | — | lecture/écriture | — | — | écrire des logs | 20 connexions, ≤ 3 s |
| `svc_payments` | — | — | lecture/écriture | — | écrire des logs | 15 connexions, ≤ 5 s |
| `svc_auth` | — | — | — | lecture/écriture | écrire des logs | 10 connexions, ≤ 3 s |
| `svc_catalog` | — | — | — | — | écrire des logs **seulement** | 10 connexions, ≤ 3 s |
| `svc_batch` | lecture | lecture | lecture | — | purge, partitions | 5 connexions, ≤ 30 min |
| `grafana_reader` | — | vue remplissage | — | — | lecture | 5 connexions |
| `monitoring` | statistiques système uniquement (`pg_monitor`) | | | | | 3 connexions |

Aucun service n'a `DELETE` sur les données métier ni le droit de créer ou modifier des tables.
`svc_catalog` est un cas particulier : les données du catalogue sont dans **MongoDB**
([`mongodb.md`](mongodb.md)), ce rôle ne sert qu'à tracer les refus 401/403 dans `ops.app_logs`.

## Données de démonstration

Générées par [`data/generator/`](../../data/generator) (graine fixe = mêmes données partout) :

| Table | Lignes (défaut) |
|---|---|
| `orders.customers` | 20 000 |
| `orders.orders` | 120 000 sur 180 jours (tendance, week-ends, soldes d'été, courbe horaire de la maquette) |
| `orders.order_items` | ~180 000 |
| `orders.order_status_history` | ~600 000 |
| `inventory.warehouses` | 6 (Paris Nord à ~92 % → alerte de saturation) |
| `inventory.stock` | ~1 400 (produit × entrepôt) |
| `inventory.reservations` | ~180 000 |
| `inventory.stock_movements` | ~170 000 |
| `payments.payments` | ~120 000 (≈ 7 % refusés car > 200 €) |
| `auth.users` | 7 comptes de démo, 5 rôles, 2 comptes techniques |
| `ops.app_logs` | ~15 000 sur 21 jours (dont ~1 700 refus 401/403) |
