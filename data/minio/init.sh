#!/bin/sh
set -eu

if [ "$MINIO_ROOT_USER" = "$MINIO_PIPELINE_USER" ]; then
    echo "Les comptes MinIO administrateur et pipeline doivent être distincts." >&2
    exit 1
fi

mc alias set lake http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" --path on

for bucket in raw staging curated consumption; do
    mc mb --ignore-existing "lake/$bucket"
    mc anonymous set none "lake/$bucket"
done

mc admin policy create lake market-lake-pipeline /work/pipeline-policy.json
mc admin user add lake "$MINIO_PIPELINE_USER" "$MINIO_PIPELINE_PASSWORD"
mc admin policy attach lake market-lake-pipeline --user "$MINIO_PIPELINE_USER"
