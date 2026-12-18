FROM apache/spark:3.5.8-java17-python3

# Spark 3.5.8 embarque le client Hadoop 3.3.4.
ADD --chmod=644 https://repo.maven.apache.org/maven2/org/apache/hadoop/hadoop-aws/3.3.4/hadoop-aws-3.3.4.jar /opt/spark/jars/
ADD --chmod=644 https://repo.maven.apache.org/maven2/com/amazonaws/aws-java-sdk-bundle/1.12.262/aws-java-sdk-bundle-1.12.262.jar /opt/spark/jars/

# ---------------------------------------------------------------------------
# Connecteurs Kafka, Delta et PostgreSQL intégrés à l'image.
#
# Pourquoi : passés en `--packages` à chaque `spark-submit`, ils étaient
# retéléchargés à chaque lancement (plusieurs minutes, et une panne sèche sans
# réseau). Une démo live ne peut pas en dépendre.
#
# On laisse spark-submit résoudre les dépendances transitives une seule fois,
# au build, plutôt que de maintenir à la main une liste de jars : les versions
# restent cohérentes avec les coordonnées ci-dessous. Ivy préfixe les fichiers
# par le groupe (`org.antlr_antlr4-runtime-…`) : on retire ce préfixe avant de
# copier, sinon `cp -n` ne reconnaît pas un jar déjà fourni par l'image et on se
# retrouve avec la même classe deux fois dans le classpath.
# ---------------------------------------------------------------------------
USER root
RUN set -eu; \
    echo 'pass' > /tmp/resolve.py; \
    /opt/spark/bin/spark-submit \
      --master 'local[1]' \
      --conf spark.jars.ivy=/tmp/.ivy2 \
      --conf spark.ui.enabled=false \
      --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.8,io.delta:delta-spark_2.12:3.2.1,org.postgresql:postgresql:42.7.7 \
      /tmp/resolve.py; \
    for jar in /tmp/.ivy2/jars/*.jar; do \
      nom=$(basename "$jar" | sed 's/^[^_]*_//'); \
      cp -n "$jar" "/opt/spark/jars/$nom"; \
    done; \
    chmod 644 /opt/spark/jars/*.jar; \
    rm -rf /tmp/.ivy2 /tmp/resolve.py /root/.ivy2 /root/.m2

# Le module PYTHON `delta` (DeltaTable, utilisé par les jobs) ne vient pas des
# jars : `--packages` l'ajoutait au PYTHONPATH au passage, ce que l'intégration
# à l'image ne fait plus. `--no-deps` évite d'installer un second PySpark par
# pip, qui entrerait en conflit avec celui de l'image.
RUN pip install --no-cache-dir --no-deps delta-spark==3.2.1
USER spark

COPY minio_smoke.py /opt/market/minio_smoke.py
