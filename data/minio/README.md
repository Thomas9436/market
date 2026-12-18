# MinIO

Stockage objet S3 du Lakehouse Market. Chaque développeur démarre sa propre instance avec le même
`docker-compose.yml` et les mêmes scripts suivis dans GitLab.

## Démarrer

```bash
python market.py minio
```

`python market.py up` inclut cette étape. Au premier lancement, les paramètres MinIO sont générés dans
`secrets/SECRETS.md` et exportés dans `.env`. Une configuration locale existante reçoit seulement les
variables MinIO manquantes.

Compose utilise les images communautaires MinIO et `mc` du [miroir Netvark sur GHCR](https://github.com/netvark/minio-docker-build#image-mirrors),
épinglées par digest multi-architecture. Le registre Quay a refusé le téléchargement anonyme lors de la validation.

| Depuis | Adresse par défaut |
|---|---|
| Navigateur, console d'administration | `http://127.0.0.1:9001` |
| Hôte, API S3 | `http://127.0.0.1:9000` |
| Spark ou autre conteneur sur `market-net`, API S3 | `http://minio:9000` |

En cas de conflit, modifiez `MINIO_API_PORT` ou `MINIO_CONSOLE_PORT` dans `secrets/SECRETS.md`,
puis relancez la commande. Les ports internes restent fixes.

## Accès aux données

La console utilise `MINIO_ROOT_USER` et `MINIO_ROOT_PASSWORD`. Les jobs utilisent
`MINIO_PIPELINE_USER` et `MINIO_PIPELINE_PASSWORD`. Leur politique autorise la lecture, l'écriture et
la suppression d'objets dans les quatre buckets privés, avec les opérations multipart nécessaires à Spark.
Pour Hadoop S3A, utilisez l'endpoint S3 du tableau, activez `fs.s3a.path.style.access` et utilisez
`s3a://raw/…` pour les premiers essais. L'endpoint local utilise HTTP.

| Bucket | Contenu |
|---|---|
| `raw` | Données sources reçues en batch ou streaming |
| `staging` | Données en cours de nettoyage et pseudonymisation |
| `curated` | Données validées et conformées |
| `consumption` | Jeux de données prêts pour les consommateurs |

Les objets sont conservés dans le volume Docker local `minio-data` après `python market.py down`.
`python market.py reset` supprime ce volume avec les autres volumes du projet. Les identifiants et
les objets du Lakehouse restent sur le poste qui les a créés.
