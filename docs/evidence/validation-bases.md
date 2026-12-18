# Validation des bases de données

Recette locale du 5 décembre 2026.

## Sauvegarde et restauration du catalogue MongoDB

La collection de démonstration `catalog.products` a été sauvegardée avec
`mongodump`, puis restaurée avec `mongorestore` dans une base de test dédiée.
La comparaison a confirmé **300 documents identiques**, **9 index identiques**
et les mêmes options de collection, dont le validateur. La restauration a
signalé **0 échec**. Le script nettoie la base de test et l'archive temporaire.

Depuis la racine du dépôt, avec MongoDB démarré et le catalogue chargé :

```bash
bash data/mongodb/scripts/restore_test.sh
```

La recette porte sur la collection des produits. Le compteur de produits et les
comptes MongoDB sont hors du périmètre de cet essai.

## Annulation d'une transaction de commande PostgreSQL

Avec le rôle `svc_orders`, le test a inséré l'en-tête et la première ligne dans
une transaction. La deuxième ligne, avec une quantité de zéro, a déclenché la
contrainte `order_items_quantity_check` (SQLSTATE `23514`). Après
`ROLLBACK`, les deux vérifications ont confirmé l'absence de l'en-tête et des
lignes de cette commande.

```text
BEGIN
INSERT 0 1
INSERT 0 1
ERROR: violates check constraint "order_items_quantity_check"
ROLLBACK
PASS: SQLSTATE 23514 - commande et première ligne annulées
```

Depuis la racine du dépôt, avec PostgreSQL démarré et les clients chargés :

```bash
bash data/postgres/tests/order_rollback.sh
```

Cette recette injecte l'erreur directement dans PostgreSQL sous le rôle du
service. Le parcours de compensation entre l'API Commandes et l'API Stock
relève des tests Saga.

## Autres preuves du volet SQL et NoSQL

- [Isolation des rôles et contraintes PostgreSQL](verify_postgres.txt)
- [Index et élagage des partitions](explain_demo.txt)
- [Sauvegarde et restauration PostgreSQL](restore_test.txt)
