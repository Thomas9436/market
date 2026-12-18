"""Superviseur d'un flux en continu : garde ses jobs Spark en écoute (volet 4).

Chaque conteneur `stream-*` du compose lance ce script avec les jobs de SON
flux, par exemple :

    python3 /work/live.py orders_kafka_to_raw.py orders_stream_overview.py

Chaque job est démarré avec l'argument `continu` (`trigger(processingTime=5 s)`)
et reste en écoute. Si l'un d'eux s'arrête — Kafka redémarré, photo batch
absente, rapprochement avec PostgreSQL en échec —, il est relancé SEUL après
une pause croissante (10 s, 20 s… jusqu'à 2 min), sans toucher à l'autre.
Il reprend alors à son checkpoint : ni perte, ni double comptage. C'est la
même mécanique que celle démontrée par `python market.py live --coupure`.

Pourquoi un superviseur en Python et pas deux conteneurs par flux ? Le
deuxième job d'un flux lit la table Delta écrite par le premier : tant que
celle-ci n'existe pas (tout premier démarrage), il échoue. Le relancer seul,
avec une pause, règle ce démarrage sans bruit ; et un flux reste UN conteneur,
qu'on arrête, coupe ou relance d'un seul geste.

Un SIGTERM (`docker compose stop`) est transmis aux jobs : Spark arrête alors
ses requêtes proprement, le checkpoint reste cohérent.
"""
import signal
import subprocess
import sys
import time

# 512 Mo de tas par JVM. Mesuré : une JVM Spark consomme en plus ~350 Mo hors
# tas (métaspace, tampons Kafka/S3, worker Python), d'où 2 Go par conteneur de
# deux jobs ; avec 640 Mo de tas et 1,6 Go de plafond, le noyau tuait un job
# (OOM) au bout de quelques minutes. L'interface web de
# Spark est coupée : personne ne la consulte ici et elle coûte de la mémoire.
SPARK_SUBMIT = [
    "/opt/spark/bin/spark-submit",
    "--master", "local[2]",
    "--driver-memory", "512m",
    "--conf", "spark.ui.enabled=false",
    "--conf", "spark.sql.shuffle.partitions=4",
    # Bornes HORS tas : sans elles, la mémoire résidente d'une JVM montait sans
    # limite (mémoire directe des clients Kafka/S3, métaspace), jusqu'au OOM.
    "--driver-java-options",
    "-XX:MaxDirectMemorySize=128m -XX:MaxMetaspaceSize=192m "
    "-XX:ReservedCodeCacheSize=96m -XX:+UseSerialGC -Xss512k",
    # Le magasin d'état garde par défaut deux versions en mémoire par partition.
    "--conf", "spark.sql.streaming.stateStore.maxBatchesToRetainInMemory=1",
]
PAUSE_MIN, PAUSE_MAX = 10, 120


def journal(message: str) -> None:
    print(f"[live {time.strftime('%H:%M:%S')}] {message}", flush=True)


def demarrer(job: str) -> subprocess.Popen:
    journal(f"démarrage de {job} (mode continu)")
    return subprocess.Popen([*SPARK_SUBMIT, f"/work/{job}", "continu"])


def main(jobs: list[str]) -> int:
    if not jobs:
        print("usage : live.py job1.py [job2.py …]", file=sys.stderr)
        return 2

    processus = {job: demarrer(job) for job in jobs}
    pauses = {job: PAUSE_MIN for job in jobs}
    relance_a: dict[str, float] = {}
    arret = False

    def arreter(signum, _frame):
        nonlocal arret
        arret = True
        journal(f"signal {signum} reçu : arrêt propre des jobs")
        for p in processus.values():
            if p.poll() is None:
                p.terminate()

    signal.signal(signal.SIGTERM, arreter)
    signal.signal(signal.SIGINT, arreter)

    while not arret:
        maintenant = time.monotonic()
        for job, p in processus.items():
            code = p.poll()
            if code is None:
                continue
            if job not in relance_a:
                journal(f"{job} s'est arrêté (code {code}) : relance dans {pauses[job]} s")
                relance_a[job] = maintenant + pauses[job]
                pauses[job] = min(pauses[job] * 2, PAUSE_MAX)
            elif maintenant >= relance_a[job]:
                del relance_a[job]
                processus[job] = demarrer(job)
        # Un job resté en vie 5 minutes est considéré comme reparti : sa
        # prochaine panne recommence avec une pause courte.
        for job, p in processus.items():
            if p.poll() is None and job not in relance_a and pauses[job] > PAUSE_MIN:
                if not hasattr(p, "debut"):
                    p.debut = maintenant  # type: ignore[attr-defined]
                elif maintenant - p.debut > 300:  # type: ignore[attr-defined]
                    pauses[job] = PAUSE_MIN
        time.sleep(1)

    for p in processus.values():
        try:
            p.wait(timeout=60)
        except subprocess.TimeoutExpired:
            p.kill()
    journal("flux arrêté")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
