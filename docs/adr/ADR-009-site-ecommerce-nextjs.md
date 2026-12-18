# ADR-009 — Site e-commerce client : Next.js en BFF, compte technique `svc-shop`

- **Statut :** acceptée (emplacement et comptes clients à confirmer par le prof, voir « Questions »)
- **Date :** 2026-11-29
- **Volet :** 3 (plateforme et API), transverse pour la démo
- **Décideurs :** équipe Market
- **Liée à :** [ADR-005](ADR-005-traefik-gateway.md) (gateway, 401/403),
  [ADR-003](ADR-003-mongodb-catalogue.md) (catalogue GraphQL),
  [ADR-008](ADR-008-nodejs-services.md) (Node 22 + TypeScript)

## Contexte

Le sujet décrit **deux interfaces** : le dashboard data (5 onglets, `ui/`) et un **site e-commerce**
pour les clients de Market. Les deux doivent n'appeler **que la gateway**.

Un obstacle apparaît dès qu'on regarde le RBAC existant : **il n'y a aucun rôle « client »**. Les cinq
rôles du sujet (`admin`, `catalog_manager`, `analyst`, `logistics`, `service_account`) sont tous des
rôles **internes**. Concrètement :

- `POST /v1/orders` exige `admin` ou `service_account` ;
- même **lire** le catalogue en GraphQL exige un des cinq rôles — seul le champ `health` est public.

Un visiteur de la boutique ne peut donc appeler aucune API du projet avec son identité.

## Décision

**Next.js 16 (App Router) + TypeScript, en BFF**, dans `ui/shop/`.

1. **Le navigateur ne parle qu'à Next** (`/api/products…`). Il ne reçoit **jamais** de jeton.
2. **Next parle à la gateway** côté serveur, avec le jeton technique du compte **`svc-shop`**
   (rôle `service_account`, scopes `catalog:read`, `orders:write`, `inventory:read`), obtenu en
   `client_credentials` sur `POST /v1/auth/token` et mis en cache jusqu'à expiration.
3. La règle « les interfaces n'appellent que la gateway » est **respectée** : le serveur Next est le
   dos de l'interface, il ne court-circuite aucun service.

Choix d'implémentation :

- **MUI + Emotion** plutôt qu'un design system écrit à la main : composants accessibles d'emblée
  (rôles ARIA, navigation clavier), et Emotion donne le CSS-in-JS avec accès au thème. Le temps
  gagné va aux volets 2 et 4, qui sont notés.
- **Design system maison par-dessus MUI** (`src/design-system/`) : l'appli n'importe jamais MUI
  directement pour un bouton ou un champ, elle passe par `Button`, `Input`, `Card`. Changer de
  bibliothèque ne toucherait que ces dossiers.
- **Un dossier par composant**, avec `.tsx`, `.styles.ts`, `.types.ts` et `.test.tsx` : la règle vaut
  pour le design system **et** pour les composants métier de `src/features/`.
- **Appels isolés dans des hooks** (`useProducts`, `useProduct`) : tout l'état d'appel (chargement,
  erreur, annulation) y est enfermé, et les composants d'affichage restent de l'**UI pure**, testables
  sans réseau.
- **Jest + React Testing Library** (et non Vitest comme les microservices) : c'est l'outillage de
  référence côté React, et `next/jest` câble le transformeur SWC sans configuration Babel. La
  divergence avec les services est assumée — ce sont deux écosystèmes.

## Conséquences

**Bonnes.** Aucun secret dans le navigateur. Le site fonctionne sans inventer de rôle ni toucher au
RBAC existant. Les prix et le stock ne sont jamais recalculés côté client : ils viennent du catalogue
et du Stock, via la gateway.

**À assumer.** Le site agit avec **une seule identité technique** : les logs `ops.app_logs` montreront
`svc-shop` comme auteur des commandes, pas le client final. Tant qu'il n'y a pas de rôle `customer`,
le lien avec le client passe par `customerRef` dans le corps de `POST /v1/orders`, pas par le jeton.

**Limite connue.** Le compte `svc-shop` peut lire tout le catalogue et créer n'importe quelle commande.
C'est le prix du choix ci-dessus ; la restriction par client devra venir d'un vrai rôle `customer`.

## Questions à trancher avec le professeur

1. **Les clients de la boutique ont-ils de vrais comptes ?** Si oui, il faut un sixième rôle
   `customer` dans `auth.roles`, des droits dédiés sur `POST /v1/orders` et
   `GET /v1/orders/{orderRef}` (le sien seulement), et la matrice RBAC change.
2. **Emplacement** : `ui/shop/` (retenu ici) ou un dossier racine `storefront/` ? L'arborescence est
   imposée par le sujet et ne prévoit que `ui/` ; `ui/shop/` + `ui/dashboard/` paraît le moindre mal.
3. **React est-il accepté** pour les deux interfaces (question ouverte n° 2 du CLAUDE.md) ?
