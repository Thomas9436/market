# `ui/shop/` — site e-commerce client

Vitrine du catalogue, panier, passage de commande et suivi pour les **clients** de Market. C'est
le **front unique** du projet : les 5 onglets du dashboard data viendront **ici**, affichés selon le
rôle connecté — `ui/dashboard/` ne sera pas créé.

Choix et limites : [ADR-009](../../docs/adr/ADR-009-site-ecommerce-nextjs.md) et
[ADR-011](../../docs/adr/ADR-011-front-unique-boutique-et-dashboard.md).

## Pourquoi un BFF, et pas des appels directs depuis le navigateur

**Il n'existe aucun rôle « client » dans le projet.** Les 5 rôles sont internes à l'équipe, et :

- `POST /v1/orders` exige `admin` ou `service_account` ;
- même lire le catalogue en GraphQL exige un des 5 rôles (seul `health` est public).

Donc le navigateur ne peut rien appeler avec son identité. Le site est un **BFF** :

```
navigateur  ──►  Next.js (src/app/api/…)  ──►  GATEWAY  ──►  catalog-service (GraphQL)
                 détient le jeton svc-shop                   orders-service (REST)
```

**Aucun jeton ne descend dans le navigateur.** Le secret du compte technique est lu dans
`process.env` par [`src/services/gateway.server.ts`](src/services/gateway.server.ts), qui ne doit
**jamais** être importé par un composant client.

## Direction artistique

Ton **éditorial** plutôt que « marketplace » : papier chaud, vert profond, titres en serif
(Instrument Serif) et interface en sans (Inter). Les deux polices sont chargées par `next/font` :
téléchargées **au build**, servies depuis notre domaine — aucune requête vers Google côté
navigateur, et aucun décalage de mise en page au chargement.

**Les produits générés n'ont aucune image.** Plutôt qu'un cadre « image manquante »,
[`ProductVisual`](src/design-system/ProductVisual) fabrique un visuel déterministe :

- la **teinte vient de la catégorie** → tous les casques se ressemblent, l'œil apprend à
  reconnaître une rubrique dans la grille ;
- seul l'**angle du dégradé vient du `product_id`** → de la variété sans sortir de la palette ;
- le **monogramme de la marque** et un grain `feTurbulence` finissent de faire oublier qu'il manque
  une photo.

Les 8 palettes sont choisies à la main dans [`src/utils/productVisual.ts`](src/utils/productVisual.ts)
(du HSL aléatoire donne presque toujours au moins une couleur criarde). Le rendu est **stable entre
serveur et navigateur** : un `Math.random()` provoquerait une erreur d'hydratation.

Autres partis pris : squelettes de chargement plutôt qu'un rond qui tourne (l'écran garde sa
structure), mode sombre complet appliqué **avant la peinture** (`InitColorSchemeScript`, pas d'éclair
blanc), `prefers-reduced-motion` respecté partout, et anneau de focus visible au clavier seulement.

## Organisation

```
src/
├── app/                  App Router : pages + BFF (api/)
│   ├── page.tsx                      catalogue
│   ├── produit/[productId]/page.tsx  fiche produit
│   ├── panier/page.tsx               panier
│   ├── commande/[orderRef]/page.tsx  suivi d'une commande
│   └── api/products/… api/orders/…   route handlers -> gateway
├── design-system/        composants réutilisables PARTOUT (Button, Input, Card)
├── features/catalogue/   composants métier (ProductCard, ProductList, ProductDetail)
├── features/panier/      AddToCart, CartLink, CartTable
├── features/commande/    CheckoutForm, OrderReceipt
├── hooks/                useProducts, useCart, useCheckout, useOrder — TOUT l'état d'appel est ici
├── services/             catalog.service.ts · orders.service.ts · orderCookie.server.ts (serveur)
│                         shopApi.ts (navigateur) · *.types.ts
├── theme/                thème MUI unique : aucune couleur en dur ailleurs
├── utils/                price.ts (centimes) · panier.ts (règles du panier, pures)
└── test/                 renderWithTheme, renderWithCart, fixtures
```

**Un dossier par composant**, toujours les mêmes quatre fichiers :

```
design-system/Input/
├── index.ts            réexport (le reste de l'appli importe depuis "@/design-system")
├── Input.tsx           UI pure
├── Input.styles.ts     Emotion, branché sur le thème
├── Input.types.ts      props
└── Input.test.tsx      Jest + React Testing Library
```

**Séparation UI / données, à respecter :** un composant d'affichage ne fait **aucun** appel réseau. Il
reçoit ses données en props. Les appels vivent dans `hooks/`, qui s'appuient sur `services/`. C'est ce
qui rend les composants testables sans serveur.

## Deux données réelles qui méritent une explication

**La disponibilité produit vient de l'API Stock**, pas d'un badge décoratif : `svc-shop` a le scope
`inventory:read` et `getInventory` autorise `service_account`. Quand le Stock ne répond pas, le niveau
est `unknown` et la fiche **n'affiche rien** — mieux vaut taire une information que prétendre « en
stock » sans le savoir.

**Les rubriques sont agrégées par le BFF**, et non lues par la query GraphQL `categories` : celle-ci
est **refusée à `service_account`** (réservée à `admin`, `catalog_manager`, `analyst`, `logistics`),
c'est une donnée de pilotage destinée au dashboard. La boutique parcourt donc le catalogue par pages
de 100 et compte elle-même, avec un cache mémoire de 5 minutes.

## Le panier vit dans le navigateur, la commande se vérifie côté serveur

Il n'existe **aucun compte client** : le panier ne peut donc pas être rangé en base au nom de
quelqu'un. Il est tenu dans `localStorage` (`market.panier.v1`) par
[`useCart`](src/hooks/useCart.tsx), et il ne contient **que** `productId` et `quantity`. Les prix
affichés sont relus au catalogue ; **aucun prix ne part vers `POST /v1/orders`**, sinon le client
choisirait ce qu'il paie.

À la validation, [`orders.service.ts`](src/services/orders.service.ts) rejoue côté serveur les
contraintes du contrat et de la base (référence client `CUS-0000001`, 50 lignes, 50 articles) avant
d'appeler la gateway, et pose l'en-tête **`Idempotency-Key`** : la clé est créée **une seule fois**
par passage en caisse (`useRef`), donc un double-clic ou un réessai après timeout ne crée jamais
deux commandes. Quand la gateway ne répond pas, l'écran le dit (`503`) et invite à réessayer
**avec la même clé**.

**Lire une commande est protégé par un cookie.** Le BFF appelle la gateway avec le compte technique
`svc-shop`, qui a le droit de lire **toutes** les commandes : sans garde, n'importe qui énumérerait
`ORD-00010001`, `ORD-00010002`… Les références des commandes passées depuis ce navigateur sont donc
écrites dans un cookie **`httpOnly` + `SameSite=Lax`** (`market_commandes`, 20 maximum), et
`GET /api/orders/{ref}` répond **403** pour une référence absente du cookie, sans jamais interroger
la gateway.

La saga est visible telle quelle : une commande `PAYMENT_FAILED` n'est pas une erreur d'écran mais
un **résultat métier**, et [`OrderReceipt`](src/features/commande/OrderReceipt) explique alors que
rien n'a été débité et que le stock réservé a été rendu automatiquement (plafond à 200 € du
`payment-service`).

## Commandes

```bash
cd ui/shop
npm install
npm run dev         # http://localhost:3000 (la gateway doit tourner)
npm test            # Jest + RTL
npm run typecheck   # tsc --noEmit
npm run build
```

Avec la plateforme : `python3 market.py up` démarre la boutique avec les autres conteneurs
(`http://localhost:3000`).

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `GATEWAY_URL` | Base de la gateway (`http://gateway:80` en Docker, `http://localhost:8080` en local) |
| `SHOP_CLIENT_ID` | `svc-shop` |
| `SHOP_CLIENT_SECRET` | Secret du compte technique — `SVC_SHOP_CLIENT_SECRET` dans `.env` |
| `GATEWAY_TIMEOUT_MS` | Timeout des appels sortants (5000 par défaut) |

Valeurs : `secrets/SECRETS.md` → `.env` (`python3 market.py env`). **Jamais en dur.**

## Ce qui reste à faire

- [x] ~~Panier et `POST /v1/orders` **avec `Idempotency-Key`**~~ — faits
- [x] ~~Page de suivi `/commande/[orderRef]`, cas `PAYMENT_FAILED` compris~~ — faite
- [x] ~~Disponibilité par produit (`GET /v1/inventory/{productId}`)~~ — faite
- [ ] Connexion (`POST /v1/auth/login`) et jeton de l'utilisateur en cookie `httpOnly`
- [ ] Les 5 onglets du dashboard, affichés selon le rôle (ADR-011)
- [ ] Images produit : le générateur n'en produit pas (visuel de remplacement en attendant)
- [ ] Comptes clients — **bloqué** : dépend de la question du rôle `customer` (ADR-009)
