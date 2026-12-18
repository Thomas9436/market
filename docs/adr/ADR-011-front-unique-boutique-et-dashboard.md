# ADR-011 — Un seul front : la boutique porte le dashboard, affiché selon le rôle

| Statut | Acceptée (décision d'équipe) |
|---|---|
| Date | 2026-12-08 |
| Volet | Transverse (3 pour le RBAC, tous pour l'affichage) |
| Liée à | [ADR-009](ADR-009-site-ecommerce-nextjs.md) — **complète** : le BFF Next.js et le compte technique `svc-shop` sont conservés tels quels ; ce qui change, c'est que `ui/dashboard/` n'existera pas, le dashboard vit dans la même application. |

## Contexte

Le sujet décrit **deux interfaces** : un site e-commerce pour les clients de Market, et un dashboard
data à 5 onglets pour l'équipe. L'arborescence imposée ne prévoit qu'un dossier `ui/`.

Deux fronts ont commencé à vivre en parallèle :

- `ui/shop/` — application **Next.js 16 + MUI** décrite par [ADR-009](ADR-009-site-ecommerce-nextjs.md),
  avec un BFF (routes `/api/*` côté serveur) qui n'appelle que la gateway : catalogue, fiche produit,
  disponibilité. ADR-009 prévoyait un second dossier `ui/dashboard/` à créer.
- `ui/overview.html` et `ui/logistics.html` — deux pages **HTML/JS statiques** qui lisent
  `data/dashboard-api/`.

Laisser les deux divergerait sur tout ce qui compte : la façon de se connecter, de porter le jeton,
d'appeler la gateway, de gérer un 401 ou un 403, et l'allure générale. Et le coût de la fusion
augmente à chaque écran ajouté.

## Options

### A. Deux applications séparées (`ui/shop/` + `ui/dashboard/`, ce que prévoyait ADR-009)

- **Pour** : sépare nettement le public du privé ; une faille sur la boutique n'expose pas le
  dashboard ; chacun peut avancer de son côté.
- **Contre** : deux fois l'authentification, le client HTTP, le design system, le `Dockerfile`, la
  configuration CI ; deux conteneurs et deux ports à expliquer en démo ; le jury voit deux produits
  à moitié finis plutôt qu'un fini.

### B. Un seul front : la boutique, qui ouvre le dashboard selon le rôle (retenue)

- **Pour** : une connexion, un client HTTP, un design system, un conteneur. **La démonstration du
  RBAC devient l'usage normal de l'application** : le même écran d'accueil ne montre pas la même
  chose selon qui est connecté, ce qui est exactement ce que demande la consigne n° 8. Un visiteur
  anonyme voit la vitrine ; un `admin` connecté voit en plus les 5 onglets.
- **Contre** : un seul conteneur exposé, donc la séparation public/privé repose entièrement sur le
  contrôle de rôle **côté serveur**, pas sur deux déploiements distincts. À compenser par de la
  rigueur (voir Conséquences).

### C. Garder les pages HTML et y greffer la boutique

- **Pour** : les deux pages existantes fonctionnent déjà contre `dashboard-api`.
- **Contre** : repart de pages sans build, sans tests, sans design system, pour porter un tunnel de
  commande et une authentification ; c'est le plus gros des trois chantiers déguisé en raccourci.

## Décision

**Option B.** `ui/shop/` (Next.js) devient **le** front du projet : vitrine publique, et dashboard à
5 onglets réservé aux rôles de l'équipe.

Règles de construction :

1. **Visiteur anonyme** : catalogue, fiche produit, panier, passage de commande. Le BFF appelle la
   gateway avec le **compte technique `svc-shop`** (`service_account`) — le visiteur n'a pas de rôle
   dans le projet, il n'existe aucun rôle « client ».
2. **Utilisateur connecté** : `POST /v1/auth/login` via la gateway ; le jeton est posé dans un
   cookie **`httpOnly` + `SameSite=Lax`**, jamais dans `localStorage` ni dans le code de la page.
   Les appels partent alors avec **le jeton de l'utilisateur**, pas avec le compte technique.
3. **L'affichage suit le rôle, le serveur décide.** Les onglets sont rendus côté serveur à partir
   des `roles` du jeton ; une URL d'onglet appelée directement par un rôle insuffisant renvoie
   **403**, et le BFF ne relaie jamais une réponse qu'il n'a pas le droit de demander. Masquer un
   onglet n'est **jamais** le contrôle : le contrôle est le `403` rendu par le service appelé.
4. **Le front n'appelle que la gateway**, depuis son BFF. Aucun appel direct à un service, aucun
   appel service depuis le navigateur.
5. Les deux pages HTML sont **reprises comme onglets** (Vue d'ensemble, Logistique) puis supprimées.

Correspondance onglets / rôles, alignée sur les contrats (source unique : `x-required-roles`) :

| Onglet | Rôles qui le voient |
|---|---|
| Vitrine, panier, commande | tout le monde, y compris anonyme |
| 1. Vue d'ensemble | admin, catalog_manager, analyst, logistics |
| 2. Commandes | admin, analyst, logistics |
| 3. Catalogue (CRUD) | admin, catalog_manager *(lecture : + analyst, logistics)* |
| 4. Logistique | admin, analyst, logistics |
| 5. Observabilité | admin |

## Conséquences

- **Ce que ça clôt** : les questions ouvertes n° 2 (framework accepté → React/Next.js) et n° 3 (où
  vit la boutique → dans `ui/`, c'est le même front).
- **Ce que ça ne clôt pas** : la question héritée d'ADR-009 — *les clients de la boutique ont-ils de
  vrais comptes ?* Aujourd'hui non, et le visiteur reste donc anonyme. Si le prof veut de vrais
  comptes clients, il faudra un sixième rôle `customer`, et c'est la matrice RBAC qui change, pas
  cette décision : un `customer` serait simplement un rôle qui ne voit **aucun** onglet.
- `ui/shop/` sera renommé **`ui/market/`** — le dossier ne contient plus seulement la boutique — mais
  **après la fusion de la MR `feat/storefront`**, pour ne pas réécrire une branche déjà poussée.
- **Le risque principal du choix B** : une erreur de contrôle de rôle expose des données internes
  sur un site public. Mesures obligatoires, non négociables :
  - `data/dashboard-api/` doit passer **derrière ForwardAuth** et vérifier les rôles ; il est
    aujourd'hui routé en `publique` sans authentification. À faire avant le premier onglet.
  - un contrat `contracts/openapi/dashboard.v1.yaml` avec `x-required-roles`, pour que la matrice
    RBAC du projet reste générée et vérifiée en CI.
  - un test e2e par rôle dans `ci/tests/e2e/` : pour chaque onglet, un rôle autorisé (200) et un
    rôle insuffisant (403), plus un appel sans jeton (401).
- **Plan B** si un contrôle se révélait insuffisant à l'approche de la soutenance : router les
  chemins du dashboard sur un second port Traefik non exposé publiquement, sans changer le code du
  front — l'option A redevient atteignable sans réécriture.
