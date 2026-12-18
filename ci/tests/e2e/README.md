# Tests de bout en bout

Ces tests parlent à la **plateforme réellement démarrée**. Aucun service n'est
remplacé par un double, aucune base n'est simulée : c'est tout l'intérêt —
vérifier que les morceaux tiennent **ensemble**, ce qu'aucun test unitaire ne
peut montrer.

```bash
python market.py up          # la plateforme doit tourner
python market.py e2e         # toute la suite  -> docs/evidence/e2e.txt
python market.py e2e -k saga # un sujet
python market.py e2e test_rbac.py -x
```

Sous macOS/Linux : `make e2e`. Directement avec pytest :
`bash ci/tests/e2e/run.sh`. En intégration continue : `bash ci/e2e.sh`
(démarre la plateforme entière, attend qu'elle réponde, joue la suite).

## Deux portes, et deux seulement

| Porte | Adresse | Ce qu'elle prouve |
|---|---|---|
| gateway | `http://localhost:8080` | c'est elle qui rend les **401** (ForwardAuth) |
| boutique | `http://localhost:3000` | le front n'appelle la gateway que depuis son BFF |

Aucun test ne joint un microservice en direct, ni PostgreSQL, ni MongoDB :
ce serait contourner ce qu'on prétend démontrer. Un test qui lirait la base
pour vérifier une commande ne dirait rien de l'API que le jury utilisera.

## Ce que chaque module vérifie

| Fichier | Sujet | Volet |
|---|---|---|
| `test_auth.py` | connexion par rôle, contenu du JWT (`sub`, `roles`, `exp` et rien d'autre), un mauvais mot de passe ne dit pas lequel des deux champs est faux, `WWW-Authenticate` sur les 401, `/v1/auth/verify` non exposée | 3 |
| `test_rbac.py` | **401 et 403 lus dans les contrats**, opération par opération et rôle par rôle ; droits GraphQL par requête et par mutation ; un 403 ne dépend pas du corps envoyé | 3, transverse |
| `test_boutique.py` | catalogue → fiche → disponibilité → commande → suivi ; idempotence du passage en caisse ; une commande d'un autre navigateur revient en 403 ; un prix envoyé par le navigateur est ignoré | 1, 3 |
| `test_saga.py` | commande > 200 € refusée (`PAYMENT_FAILED` / `amount_above_limit`), **stock rendu**, aucun paiement autorisé, rejeu sans double réservation, et le cas heureux comme témoin | 3 |
| `test_dashboard.py` | session en cookie `httpOnly`, onglets servis par `allowedTabs`, **forcer l'URL d'un onglet interdit donne un 403 sur les données**, le BFF n'est pas un relais ouvert | tous |

## Deux partis pris

**Les droits ne sont pas recopiés ici.** `test_rbac.py` lit
`x-required-roles` dans `contracts/openapi/*.v1.yaml` et joue chaque opération
de lecture avec chaque rôle. Une liste écrite à la main dans un test finit
toujours par mentir — et elle mentirait dans le sens rassurant. Le seul
tableau écrit en dur est celui des **onglets** (`test_auth.py`) : il vient de
l'ADR-011, et si `auth-service` change d'avis, on veut le savoir, pas s'y
aligner en silence.

**Seules les lectures sont jouées en boucle.** Les écritures (créer une
commande, modifier un stock) changent l'état de la plateforme ; elles sont
couvertes par les parcours de `test_boutique.py` et `test_saga.py`, écrits pour
être **rejouables** : les commandes du test de saga dépassent toutes la limite
de paiement, donc elles ne consomment rien, et le cas heureux choisit un
produit dont le stock disponible a été vérifié.

## Ce qui peut faire échouer la suite sans que rien ne soit cassé

- **Plateforme éteinte** → les tests sont *skippés* avec le message
  « lancez `python market.py up` », pas en échec.
- **429 à la connexion** : `/v1/auth/login` est limité à 10 appels par minute
  (middleware `rate-limit-login`), et la suite déclenche elle-même cette
  protection. Les fixtures patientent au lieu de la desserrer, et ouvrent **une
  seule** session par rôle.
- **503 sur un onglet du dashboard** : le relevé n'est pas publié dans le
  Lakehouse (jobs Spark pas lancés). Les tests l'acceptent — ils vérifient le
  droit d'entrer, pas le contenu. `python market.py lake-run` puis
  `stream-orders` / `stream-stock` / `stream-clics` remplissent les écrans.
- **Compte verrouillé** : cinq mots de passe faux de suite verrouillent un
  compte 15 minutes. Le test qui essaie un mauvais mot de passe dépend
  volontairement de la fixture `jetons`, pour qu'une connexion **réussie** ait
  remis le compteur à zéro avant.

## Aucun secret n'apparaît dans la sortie

Les mots de passe viennent de `.env` (lui-même produit depuis
`secrets/SECRETS.md`). Deux précautions, parce que la sortie de la CI est
archivée pendant 30 jours :

- la fixture `env` n'est pas un `dict` mais un objet dont le `repr` ne montre
  **aucune valeur** — pytest affiche les fixtures des tests en échec ;
- les fonctions qui reçoivent un mot de passe posent `__tracebackhide__`, ce
  qui retire leur cadre d'appel des rapports d'erreur.

En cas d'échec de connexion, le test montre le **code HTTP**, jamais le secret.

## Dépendances

`pytest` et `PyYAML` (lecture des contrats). Le client HTTP
(`client.py`) n'utilise que la bibliothèque standard : une démonstration locale
ne doit pas dépendre d'un téléchargement. `run.sh` et `python market.py e2e`
installent les deux paquets s'ils manquent.
