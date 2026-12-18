# Batch Java Spring — abandonné

**Ce dossier reste vide : il n'y a pas de code Java dans le projet.**

Le batch du volet 2 est écrit en **PySpark**, dans [`../spark/`](../spark/) : export PostgreSQL → zone
`raw`, passage vers `staging` / `curated` / `consumption`, purge des logs (`ops.purge_logs`), création
des partitions.

Pourquoi : un seul moteur pour le batch et le streaming (Spark est déjà imposé pour le temps réel),
écriture Delta native, et les contrôles qualité sont partagés au lieu d'être réécrits. Le
raisonnement complet, les options écartées et le plan B sont dans
[ADR-009](../../../docs/adr/ADR-009-pyspark-pour-le-batch.md).

C'est un **écart à la consigne n° 6 du cours**, assumé et à faire valider par le professeur. Le
dossier est conservé — l'arborescence est imposée — pour que celui qui le cherche trouve ici la
raison de son absence plutôt qu'un vide.

Rôle PostgreSQL inchangé : `svc_batch` (lecture seule sur `orders` / `inventory` / `payments` +
fonctions de purge et de partitionnement), secrets lus depuis `.env`.
