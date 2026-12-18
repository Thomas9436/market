# ADR-015 — Le client d'une commande est identifié par la session, plus par une référence saisie

- **Statut :** acceptée
- **Date :** 2026-12-10
- **Volet :** 3 (plateforme et API), transverse avec le front
- **Décideurs :** équipe Market
- **Liée à :** [ADR-009](ADR-009-site-ecommerce-nextjs.md) (site e-commerce, aucun rôle « client »),
  [ADR-011](ADR-011-front-unique-boutique-et-dashboard.md) (un seul front, une seule connexion),
  [ADR-001](ADR-001-postgresql-pour-commandes-stock-paiement.md) (`orders.customers` est la source
  d'identité d'un client)

## Contexte

Jusqu'ici, le passage en caisse demandait une **référence client** au format `CUS-0000001`. Ce champ
venait d'un raisonnement juste et d'une conclusion mauvaise :

- juste : `orders.customers` est la seule source d'identité d'un client, et la colonne
  `customer_ref` est obligatoire (`NOT NULL`, `CHECK` de format) ;
- juste : il n'existe **aucun rôle « client »** dans le projet, et `POST /v1/orders` n'autorise que
  `admin` et `service_account` ;
- mauvais : en déduire que le visiteur doit **saisir** cette référence.

Trois conséquences qui se voient à l'usage :

1. **Personne n'a cette référence.** Un visiteur ne peut pas commander sans la connaître, et rien
   dans le parcours ne la lui donne. À la démonstration, il faut aller la chercher en base.
2. **Elle laisse commander au nom de quelqu'un d'autre.** `CUS-0000001`, `CUS-0000002`… s'énumèrent.
   La commande part avec le compte technique `svc-shop`, qui a le droit de créer une commande pour
   n'importe quel client : le champ était donc une porte d'entrée, pas une identification.
3. **Elle contredit le reste du front.** Depuis l'ADR-011, le site a une connexion, un cookie
   `httpOnly` et un profil servi par `GET /v1/me`. L'identité existait déjà ; l'écran la demandait
   quand même.

## Options étudiées

| Option | Pour | Contre |
|---|---|---|
| **Le serveur résout le client depuis la session** (retenue) | Rien à saisir ; le navigateur n'a plus aucune prise sur l'identité de l'acheteur ; aucun nouveau rôle ; la matrice RBAC ne bouge pas | Il faut créer la fiche client au premier achat, donc une écriture de plus dans `orders.customers` |
| Garder le champ, mais le pré-remplir | Changement minuscule | Un champ pré-rempli reste modifiable : le trou de sécurité reste entier |
| Créer un sixième rôle `customer` (vrais comptes clients) | Modèle le plus proche d'un vrai e-commerce | Change la matrice RBAC, le realm, les contrats et les tests ; c'est la **question ouverte n° 3** posée au professeur, pas une décision d'équipe |
| Commander avec le jeton de la personne connectée | Plus de compte technique dans le circuit | `POST /v1/orders` n'autorise que `admin` : `analyst`, `logistics` et `catalog_manager` ne pourraient plus acheter. Il faudrait ouvrir cette route à tous les rôles, ce qui affaiblit le moindre privilège pour une raison cosmétique |

## Décision

**L'appel reste technique, l'identité devient celle de la session.** Deux choses séparées, qu'on
mélangeait :

- qui **appelle** l'API Commandes : le compte technique `svc-shop` (`service_account`), comme avant.
  La matrice RBAC est inchangée ;
- qui **achète** : la personne connectée. Le BFF lit son courriel dans le cookie `httpOnly` (jamais
  dans le corps de la requête du navigateur) et le transmet à l'API.

Concrètement :

1. **Contrat** ([`contracts/openapi/orders.v1.yaml`](../../contracts/openapi/orders.v1.yaml)) :
   `customerRef` n'est plus obligatoire. `CreateOrderRequest` exige désormais **l'un ou l'autre**
   (`anyOf`) :
   - `customerRef` — la voie des appels techniques (batch, reprise de données, démonstration `curl`) ;
   - `customerEmail` (+ `customerName` facultatif) — la voie de la boutique.
2. **`orders-service`** retrouve la ligne de `orders.customers` par son courriel (colonne
   `CITEXT UNIQUE`), ou **la crée au premier achat** en calculant la prochaine référence
   (`CUS-` + identifiant sur 7 chiffres). C'est ce service, et lui seul, qui écrit dans ce schéma —
   aucun service ne lit la base d'un autre.
3. **La boutique** exige une session pour commander : `POST /api/orders` répond **401** sans cookie,
   et la page panier remplace le formulaire par « Connectez-vous pour commander »
   (`/connexion?suite=/panier`). Parcourir le catalogue, remplir un panier, consulter une fiche
   produit restent **publics** : seul le passage en caisse demande un compte.
4. **Le champ « Référence client » disparaît** du formulaire. Si le navigateur envoie quand même un
   `customerRef` ou un `customerEmail`, le route handler les **ignore** : il ne garde du corps reçu
   que les quantités et l'adresse de livraison.

## Conséquences

**Ce qu'on gagne.** Le parcours tient debout sans connaissance préalable : se connecter, mettre au
panier, commander. L'identité de l'acheteur n'est plus falsifiable depuis le navigateur — c'est le
même raisonnement que pour les prix, qui viennent du Catalogue et jamais du client. Et la
démonstration devant le jury n'a plus besoin d'un détour par `psql`.

**Ce qu'on accepte.** Les comptes de démonstration sont des comptes **internes** (`admin`,
`analyst`, `logistics`, `catalog_manager`). Les faire acheter est artificiel : dans un vrai Market,
ce seraient des comptes clients. C'est assumé et c'est dit à la soutenance — la question des vrais
comptes clients reste posée au professeur (question ouverte n° 3). Si la réponse est « oui », rien
de ce qui est décidé ici n'est à défaire : il suffira d'ajouter le rôle `customer` et de laisser la
même résolution par courriel faire son travail.

**Ce qu'on surveille.** Une fiche client est créée à la volée : c'est une écriture déclenchée par un
achat, pas par une API publique d'inscription. Deux achats simultanés d'un client inconnu peuvent
viser la même référence ; la contrainte d'unicité tranche et le service réessaie (trois fois). Le
courriel n'apparaît **ni dans les journaux, ni dans les événements Kafka** : les messages ne portent
que `customer_ref`, et le Lakehouse remplace le courriel par un code dès la zone `staging`
(ADR-004).

## Preuves

```bash
python market.py e2e -k boutique     # 12 tests : anonyme refusé (401), commande connectée, prix et
                                     # identité envoyés par le navigateur ignorés
```

- `test_un_visiteur_anonyme_ne_peut_pas_commander` — `POST /api/orders` sans cookie → **401**.
- `test_le_navigateur_n_envoie_aucun_prix` — un corps qui contient `customerRef: CUS-0000001`,
  `customerEmail` d'un autre, `unitPriceCents` et `totalCents` produit une commande au **vrai** prix
  et au **vrai** client.
- En base, après un premier achat :
  `SELECT customer_ref, email FROM orders.customers WHERE email = 'logistics@market.test';` →
  une ligne créée par la commande elle-même.
