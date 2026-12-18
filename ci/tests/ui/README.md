# `ci/tests/ui/` — parcours visuels de l'interface

Une commande : `python market.py ui` (la plateforme doit tourner).

Ces tests ouvrent **un vrai Chrome** (Playwright, `channel: "chrome"` : aucun navigateur à
télécharger) et parcourent l'interface comme un humain : la vitrine publique, une fiche produit, le
panier, puis **les cinq onglets du dashboard avec chacun des quatre rôles**. Ils vérifient trois
choses qu'aucun test unitaire ne voit :

| Ce qui est vérifié | Pourquoi ça compte |
|---|---|
| **Aucune erreur dans la console** du navigateur | une erreur rouge sur la page d'accueil pendant la démo, c'est une panne aux yeux du jury |
| **Aucune requête en échec** (hors 403 attendus) | un appel cassé ne se voit pas toujours à l'écran : la page affiche simplement du vide |
| **Chaque onglet autorisé montre des données**, chaque onglet interdit affiche **HTTP 403** | c'est la démonstration du RBAC : masquer n'est jamais le contrôle |

Et ils écrivent une **capture pleine page** de chaque écran dans `captures/` (ignoré par Git) :
c'est ce qui permet de relire la mise en page après une modification, et de repérer ce qu'un test
d'accessibilité ne dit pas — un panneau vide, une colonne coupée, un libellé périmé.

## Ce que ces tests ont déjà trouvé

- la **jauge de remplissage** des entrepôts ne s'affichait pas du tout (un `<span>` en `inline`
  ignore `width` et `height`) ;
- le **monogramme des produits** mesurait 5 px (`font-size` en pourcentage au lieu d'unités de
  conteneur) : la vitrine n'était qu'une grille d'aplats beiges ;
- `/favicon.ico` répondait **404** (onglet sans icône) ;
- `GET /api/auth/me` répondait **401** à un visiteur anonyme, donc une erreur rouge dans la console
  sur chaque page publique — alors que « personne n'est connecté » est une réponse, pas une panne ;
- le pied de page annonçait comme « à venir » le panier, le suivi et les comptes, tous livrés ;
- l'onglet Observabilité parlait de « huit règles » alors qu'il y en a dix.

## Conventions

- **Aucun mot de passe ici** : `comptes.ts` lit `.env`, généré depuis `secrets/SECRETS.md`.
- Les tests ne démarrent pas la plateforme (`python market.py up` le fait) : un test qui démarre
  lui-même ce qu'il teste ne teste plus la même chose.
- `workers: 1` : les captures doivent être comparables d'une exécution à l'autre.
