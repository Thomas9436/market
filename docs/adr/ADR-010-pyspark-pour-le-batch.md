# ADR-010 — PySpark pour l'ingestion batch, à la place de Java Spring Batch

| Statut | Acceptée (décision d'équipe, **à faire valider par le professeur**) |
|---|---|
| Date | 2026-12-08 |
| Volet | 2 (Data Lake & Lakehouse) |

## Contexte

Le volet 2 exige une **ingestion batch** vers la zone `raw` du lakehouse, en plus du streaming.
Deux travaux périodiques s'y ajoutent : la purge des logs (`ops.purge_logs`) et la création des
partitions mensuelles (`orders.ensure_monthly_partitions`, `ops.ensure_log_partitions`).

La consigne n° 6 du cours demande ce batch **en Java Spring Batch**. Le dossier
`data/batch/spring-batch/` est resté vide ; le batch a été écrit en PySpark
(`data/batch/spark/`, 9 jobs, branche `feat/lakehouse-staging`, en attente de fusion) et alimente
réellement les 4 zones.

Deux faits pèsent sur la décision :

- **Spark est déjà la consigne du projet** pour le streaming et les transformations (consigne n° 3,
  « ne jamais utiliser Flink »). Les jobs batch et streaming partagent donc le même moteur, le même
  conteneur, les mêmes connecteurs Delta et S3A, et les mêmes conventions de chemins.
- Le reste de la plateforme est en **Node.js/TypeScript et Python**. Introduire Java ajoute une
  chaîne de compilation (JDK, Maven, image Docker dédiée) pour trois traitements.

## Options

### A. Java Spring Batch (ce que demande la consigne)

- **Pour** : conforme à la lettre du cours ; `JobRepository` qui garde l'état des exécutions,
  reprise sur incident, découpage *reader / processor / writer* ; `spring.config.import` lit `.env`
  comme le prévoit la consigne.
- **Contre** : deuxième écosystème à maintenir pour 3 jobs ; l'écriture Delta depuis Java suppose
  `delta-standalone` ou un appel à Spark, donc **Spark quand même** derrière ; duplication de la
  logique de pseudonymisation et des contrôles qualité déjà écrits en PySpark ; temps de build
  ajouté à une CI qui doit passer à chaque commit.

### B. PySpark (retenue)

- **Pour** : un seul moteur pour batch et streaming, donc un seul jeu de connecteurs et de chemins ;
  écriture Delta native ; les contrôles qualité et la pseudonymisation sont partagés avec les jobs
  streaming au lieu d'être réécrits ; démarre avec le `docker compose` existant, rien à compiler.
- **Contre** : **s'écarte d'une consigne écrite** ; pas de `JobRepository`, donc l'état des
  exécutions est porté par les checkpoints Spark et l'idempotence des écritures Delta, pas par un
  suivi de jobs dédié.

### C. Les deux (PySpark pour le lakehouse, Spring Batch pour purge et partitions)

- **Pour** : respecte la consigne sur un périmètre réduit et réel.
- **Contre** : deux ordonnanceurs pour un même besoin ; un conteneur Java entier pour deux appels
  `SELECT` ; complique la commande unique de démarrage sans rien apporter à la démonstration.

## Décision

**Option B : tout le batch en PySpark.** Le critère retenu est la **cohérence du socle de
traitement** : Spark est déjà imposé pour le streaming, et faire passer les mêmes données par deux
moteurs différents multiplie les sources d'écart entre ce que montre le dashboard et ce que
contient le lakehouse, sans rien démontrer de plus sur le volet 2 (zones, Delta, time-travel,
qualité, catalogue).

Ce choix ne touche pas au théorème CAP : le batch lit PostgreSQL en lecture seule et écrit dans
Delta, dont les écritures sont atomiques par transaction de table.

## Conséquences

- `data/batch/spring-batch/` reste **vide**, avec un README qui renvoie à cette décision (le dossier
  fait partie de l'arborescence imposée, autant qu'il explique son propre vide) ; `data/batch/spark/`
  est le seul batch du projet. La consigne n° 6 de `CLAUDE.md` est modifiée en conséquence.
- Garanties à assurer autrement que par un `JobRepository` : chaque job doit être **rejouable sans
  doublon** (écriture Delta en `overwrite` de partition ou `MERGE` sur clé), et tracer son exécution
  (date, lignes lues, lignes mises en quarantaine) dans le rapport qualité.
- **Risque assumé, à porter devant le jury** : c'est un écart à une consigne écrite. La question est
  posée au professeur ; s'il refuse, le plan B est l'**option C** — un module Spring Batch minimal
  limité à la purge des logs et aux partitions, qui ne touche pas au lakehouse et peut être ajouté
  sans défaire les jobs PySpark existants.
- Argument à tenir en soutenance : le sujet évalue l'**ingestion batch** et la maîtrise des zones du
  lakehouse, pas le framework ; le même moteur pour les deux modes d'ingestion est une décision
  d'architecte, documentée ici.
