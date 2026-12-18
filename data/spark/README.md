# Spark : test de lecture et d’écriture dans MinIO

Ce premier job PySpark tourne dans un conteneur en mode local. Il lit un CSV dans `raw`, calcule le
taux de remplissage des entrepôts, puis écrit le résultat dans `staging`.

1. Depuis la racine du dépôt, lancez `python market.py minio`.
2. Ouvrez la console MinIO à `http://127.0.0.1:9001`, ouvrez `raw` et téléversez le fichier
   [minio-smoke.csv](minio-smoke.csv). Le fichier doit s'appeler `minio-smoke.csv` à la racine du bucket.
3. Lancez le job depuis la racine du dépôt :

```bash
docker compose run --rm --build spark-minio
```

Le premier lancement construit l'image. Spark se connecte à `http://minio:9000` sur le réseau Compose
avec les identifiants locaux `MINIO_PIPELINE_*`.

## Ce que l'image contient

[`Dockerfile`](Dockerfile) part de `apache/spark:3.5.8-java17-python3` et y ajoute **tous** les
connecteurs du projet, pour qu'aucun `spark-submit` n'ait à les télécharger :

| Connecteur | Pourquoi |
|---|---|
| `hadoop-aws` + `aws-java-sdk-bundle` | accès S3A à MinIO |
| `spark-sql-kafka-0-10` (+ `kafka-clients`, `commons-pool2`) | lecture des topics Kafka (volet 4) |
| `delta-spark` (jar + module Python `delta`) | tables Delta, time-travel (volet 2) |
| `postgresql` | export JDBC PostgreSQL → zone `raw` (batch) |

Les dépendances transitives sont résolues **une seule fois, au build**, par un `spark-submit` à vide :
les versions restent donc cohérentes avec les coordonnées Maven écrites dans le `Dockerfile`, sans
liste de jars à maintenir à la main. Conséquence pratique : les jobs démarrent en quelques secondes et
tournent **hors ligne**, ce qui enlève un risque de la démo devant le jury.

Le terminal affiche le CSV source puis les taux attendus, `WH-01 = 95 %` et `WH-02 = 30 %`.
Dans la console MinIO, ouvrez `staging` puis `minio-smoke/` et téléchargez le fichier `part-*.csv`.
À chaque exécution, seul le préfixe de test `staging/minio-smoke/` est remplacé.
