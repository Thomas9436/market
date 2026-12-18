# ADR-004 — Data Lake sur MinIO, tables Delta Lake, quatre zones aux règles de passage écrites

- **Statut :** acceptée
- **Date :** 2026-12-08
- **Volet :** 2 (Data Lake & Lakehouse)
- **Décideurs :** équipe Market
- **Liée à :** [ADR-001](ADR-001-postgresql-donnees-transactionnelles.md) (la source transactionnelle),
  [ADR-010](ADR-010-pyspark-pour-le-batch.md) (PySpark pour le batch),
  [ADR-012](ADR-012-stock-temps-reel-watermark.md) (le flux qui écrit dans les mêmes zones)

## Contexte

Le volet 2 impose un stockage objet (« MinIO, pas un dossier local »), quatre zones
`raw / staging / curated / consumption` **avec des règles de passage**, un format de table qui
garde l'historique et sache faire du **time-travel**, des contrôles de qualité avec mise de côté
des lignes rejetées, un **catalogue de données** et une ingestion **batch et streaming**.

Les contraintes du projet pèsent sur le choix :

- tout doit tourner **en local, en une commande**, sur les portables de l'équipe (ADR-002) ;
- deux chemins d'écriture coexistent sur les mêmes zones : le **batch** (export JDBC de PostgreSQL)
  et le **flux** Spark Structured Streaming (ADR-012). Ils écrivent parfois dans le même bucket au
  même moment ;
- la zone `consumption` est lue par une **API** (`dashboard-api`) pendant que les jobs la
  réécrivent : un lecteur ne doit jamais voir une table à moitié écrite ;
- une donnée personnelle (le courriel client) entre dans le lac et doit en ressortir pseudonymisée
  **dès `staging`**.

## Options étudiées

### Le stockage

| Option | Pour | Contre |
|---|---|---|
| **MinIO** (retenue) | API S3 réelle : le code écrit `s3a://…`, exactement comme il le ferait sur AWS S3 ; un conteneur, une console, des politiques d'accès par utilisateur | Une brique de plus à démarrer ; les objets vivent dans un volume Docker |
| Dossier monté dans les conteneurs | Zéro installation | **Exclu par le sujet**, et faux : pas de politique d'accès, pas d'écriture concurrente propre, et le code devient non transposable au cloud |
| HDFS | Le classique du monde Hadoop | Lourd (NameNode + DataNodes) pour un poste local, et ce n'est plus la cible des déploiements actuels |

### Le format de table

| Option | Pour | Contre |
|---|---|---|
| **Delta Lake** (retenue) | Journal de transactions : écritures **atomiques** (pas de lecture à moitié écrite), **historique et time-travel** (`versionAsOf`, `timestampAsOf`), `MERGE` idempotent, schéma contrôlé. Intégré à Spark, qui est déjà imposé | Un journal `_delta_log` à ne pas supprimer à la main ; le `VACUUM` finit par effacer les vieilles versions |
| Parquet nu | Simple, lisible par tout | Pas d'atomicité : un job interrompu laisse des `part-*` incohérents que l'API lirait. **Aucun historique**, donc pas de time-travel : exigence du sujet non tenue. Pas de `MERGE` : l'ingestion incrémentale redevient un « tout réécrire » |
| Apache Iceberg | Mêmes garanties, format ouvert, très bonne gestion des partitions | Aucun gain décisif ici, et l'intégration Spark + le `MERGE` Delta sont ceux que l'équipe maîtrise. Choix de vitesse d'exécution, assumé |
| Apache Hudi | Fort sur l'upsert en flux | Configuration plus exigeante, communauté Spark locale plus mince dans l'équipe |

## Décision

**MinIO (quatre buckets) + tables Delta Lake**, avec des règles de passage qui ne sont pas des
intentions mais des **contrôles exécutés par les jobs**.

| Zone | Ce qu'on y met | Ce qui est interdit | Qui écrit |
|---|---|---|---|
| `raw` | La donnée **telle que reçue** : export JDBC des six tables PostgreSQL, messages Kafka bruts. Doublons conservés. | Corriger, filtrer, renommer. Rien n'est « réparé » ici : on doit pouvoir rejouer toute la chaîne depuis `raw`. | `postgres_to_raw.py`, `stock_kafka_to_raw.py` |
| `staging` | Dédoublonnage, typage, **pseudonymisation du courriel** (SHA-256 salé, colonne `email_code`, la colonne `email` est supprimée), état courant du flux. | Qu'une donnée personnelle en clair en sorte. Qu'une ligne non contrôlée passe en `curated`. | `customers_raw_to_staging.py`, `stock_lakehouse.py`, `stock_stream_current.py` |
| `curated` | Données **validées et conformées**, une ligne par clé métier. Les lignes rejetées sont écrites dans `curated/quarantine/…` avec un `error_reason`. | Publier alors qu'un contrôle a échoué : le job **s'arrête** et `curated` garde sa version précédente. | `stock_lakehouse.py`, `customers_staging_to_curated.py`, `orders_lakehouse.py`, `order_items_payments_lakehouse.py` |
| `consumption` | Jeux prêts à servir : taux de remplissage, ventes brutes par jour, relevés JSON lus par l'API. | Y faire la moindre règle de gestion nouvelle : tout ce qui s'y trouve se déduit de `curated` (ou du flux, ADR-012). | `gross_sales_consumption.py`, `overview_summary.py`, `stock_stream_current.py`, `data_catalog.py` |

Trois conséquences de forme découlent directement de ce tableau :

- **Un contrôle qualité en échec bloque la publication.** `stock_lakehouse.py` compte les clés en
  double, les quantités négatives et les `reserved > quantity`, écrit ces lignes en quarantaine,
  puis lève une erreur avant d'écrire `curated`. Un chiffre faux ne peut pas arriver dans l'écran :
  l'écran garde l'ancien, et le job échoue bruyamment.
- **Le courriel disparaît à l'entrée de `staging`,** pas à la sortie de `curated`. Le sel vient de
  `CUSTOMER_EMAIL_SALT` dans `.env` ; sans lui, le job refuse de démarrer. Seule `raw` contient
  encore des adresses, et c'est la zone que personne n'expose.
- **Le catalogue de données est produit par un job**
  ([`data_catalog.py`](../../data/batch/spark/data_catalog.py)) : la description, la source et le
  responsable sont écrits à la main dans un fichier versionné, mais la **fraîcheur** (version Delta,
  date du dernier commit, nombre de lignes) est **mesurée sur les tables**. Le job signale en plus
  toute table Delta publiée qui n'est pas déclarée. Un catalogue recopié à la main ment dès le
  lendemain ; celui-ci ne peut mentir que si quelqu'un ment dans la partie descriptive.

## Conséquences

**Ce que cela apporte.**

- Le **time-travel est démontrable sur une vraie table** : `python market.py time-travel` publie une
  version de `curated/postgres/stock/`, passe un vrai mouvement de stock par l'API, republie, puis
  relit l'état d'avant par `versionAsOf` **et** par `timestampAsOf`. Preuve :
  [`docs/evidence/time_travel_delta.txt`](../evidence/time_travel_delta.txt).
- L'**API ne voit jamais une table à moitié écrite** : le commit Delta est atomique. C'est ce qui
  rend tenable qu'un job réécrive `consumption` pendant que le dashboard la lit.
- Le batch et le flux **écrivent dans les mêmes zones sans se marcher dessus**, parce que chacun a
  ses tables et que la table commune (`inventory-current`) est publiée par un seul job.
- Rejouer toute la chaîne depuis `raw` est possible : aucune transformation n'est perdue en route.

**Ce que cela coûte.**

- Une brique de plus (MinIO) et des identifiants de plus (`MINIO_PIPELINE_*`).
- Le `_delta_log` grossit à chaque passage du batch. Sur un poste de démonstration, c'est négligeable ;
  en production il faudrait un `VACUUM` périodique — qui **supprime les vieilles versions** et donc
  réduit la fenêtre de time-travel. Arbitrage à poser le jour où le lac quitte le portable :
  7 jours de rétention est le défaut Delta, et il convient à ce projet.
- Le time-travel n'est pas une sauvegarde : il vit dans le même bucket que la table. Une perte du
  volume MinIO emporte l'historique — c'est PostgreSQL qui reste la source de vérité, et c'est
  lui qui est sauvegardé (`python market.py backup`).

**Plan B.** Si MinIO posait problème sur un poste, le même code fonctionne sur AWS S3 en changeant la
seule variable `spark.hadoop.fs.s3a.endpoint` : rien dans les jobs n'est spécifique à MinIO. Si Delta
posait problème, le repli serait Iceberg, au prix d'une réécriture des `MERGE` — mais pas de Parquet
nu, qui ferait perdre deux exigences du sujet (atomicité, time-travel).
