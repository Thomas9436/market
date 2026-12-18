#!/usr/bin/env python3
"""
market.py — point d'entrée unique du projet Market (Windows, macOS, Linux).

Usage :  python market.py <commande>

  up            Crée les secrets si besoin, génère .env, démarre TOUTE la plateforme (bases, 5 API,
                gateway, boutique, MinIO et dashboard logistique) et charge les données
  minio         Démarre MinIO seul et initialise les quatre buckets du Lakehouse
  lake-run      Exécute le batch Lakehouse et rapproche les ventes avec PostgreSQL
  catalog       Catalogue de données : origine, responsable, fraîcheur mesurée sur les tables
                -> consumption/catalog/data-catalog.json et docs/evidence/data_catalog.txt
  time-travel   Preuve du time-travel Delta : mouvement de stock réel, puis lecture de la
                version précédente  -> docs/evidence/time_travel_delta.txt
  circuit       Circuit breaker montré OUVERT : paiement coupé, commandes refusées en quelques
                ms, stock rendu par la saga, puis refermeture  -> docs/evidence/circuit_breaker.txt
  test-integration [services]
                Tests d'intégration des services sur une COPIE jetable de la base
                (market_test) : la base de démo et Kafka restent intacts
  bulkhead      Bulkhead montré : paiement ralenti, 20 commandes en 2 s, au-delà de 10
                appels en cours les suivantes sont refusées tout de suite
                -> docs/evidence/bulkhead.txt
  debit         Limitation de débit de la gateway : une rafale de 200 requêtes, les 429
                apparaissent au-delà de la rafale autorisée  -> docs/evidence/rate_limit.txt
  charge [args] Test de charge Locust par la gateway (p95/p99, débit, erreurs)
                -> docs/evidence/load_test.txt (--utilisateurs N, --duree 60s)
  live          Les trois flux temps réel EN CONTINU (démarrés aussi par `up`)
                (--etat : où en est chaque flux ; --arret : les arrête ;
                 --coupure : arrêt brutal du flux des commandes puis reprise au checkpoint)
  stream-stock  Flux logistique : market.stock.events -> raw -> état courant -> consumption
                (--rejeu : relit le topic depuis le début, preuve de la déduplication)
  stream-orders Flux des commandes : market.orders.events -> raw -> registre -> relevé horaire
                de la Vue d'ensemble, rapproché de PostgreSQL heure par heure
                (--rejeu : relit le topic depuis le début, preuve de la déduplication)
  clics         Simule du trafic de boutique sur market.shop.clicks (--sessions N, --debit N)
  stream-clics  Flux de la boutique : clics -> raw -> fenêtres de session -> panier abandonné
                et pic de fraude, plus le suivi du flux (messages/s, retard)
                (--rejeu : relit le topic depuis le début, preuve de la déduplication)
  fraude [n]    Passe n commandes au-dessus de 200 € pour un même client : vrais refus de
                paiement, donc vrai pic de fraude  -> docs/evidence/pic_de_fraude.txt
  trafic [args] Activité EN DIRECT pour la démo : vraies commandes par la gateway, dont une
                part refusée (> 200 €) — `--rythme 3 --duree 5m --refus 15`, Ctrl+C pour arrêter
  demo --repetition  Joue le script de 10 min de bout en bout (navigateur + terminal), chronométré
                -> docs/evidence/repetition_demo.txt (modifie la base : reset ensuite)
  demo [--reparer]  Vérifie AVANT la soutenance tout ce qui peut rater la démo (conteneurs,
                flux, rôles, fraîcheur des relevés, rapprochement, Prometheus), commande de secours
                pour chaque point rouge  -> docs/evidence/demo_pret.txt
  kafka         Démarre Kafka seul et crée les topics décrits dans data/kafka/topics.conf
  events [topic] [n]  Affiche les n premiers messages d'un topic (défaut : market.orders.events, 10)
  outbox-demo   Preuve du motif outbox : broker arrêté -> commande acceptée -> rien de perdu
                -> docs/evidence/kafka_outbox.txt
  down          Arrête les conteneurs (les données sont conservées)
  reset         Supprime TOUTES les données (volumes) puis relance `up`
  status        État des conteneurs
  secrets       Crée secrets/SECRETS.md (mots de passe aléatoires) et les clés RSA de signature
  env           Convertit secrets/SECRETS.md en .env (et met à jour .env.example)
  seed          (Re)charge les données de démonstration  (seed --force pour écraser)
  psql [role]   Ouvre un terminal SQL (role : admin | orders | inventory | payments | auth | catalog | batch | dashboard)
  mongosh       Ouvre un terminal MongoDB sur la base `catalog` (rôle svc_catalog)
  token [compte] Récupère un JWT via la gateway (défaut : admin@market.test) — pour les démos et curl
  verify        Lance les tests d'invariants PostgreSQL (data/postgres/tests/verify.sql)
  e2e [args]    Tests de bout en bout sur la plateforme démarrée (parcours boutique, saga,
                401/403 rôle par rôle, onglets du dashboard). Les arguments vont à pytest
                -> docs/evidence/e2e.txt
  ui [args]     Parcours visuels dans un vrai Chrome : vitrine et 5 onglets pour chaque rôle,
                captures pleine page, zéro erreur console  -> ci/tests/ui/captures/
  rbac-demo     Preuve des 401/403 du dashboard, rôle par rôle  -> docs/evidence/rbac_dashboard.txt
  observability Cibles collectées, règles d'alerte et chiffres mesurés (Prometheus, Grafana)
                (--alerte : coupe un service et attend que l'alerte se déclenche ;
                 --traces : passe une commande et retrouve sa trace OpenTelemetry dans Tempo)
                -> docs/evidence/observabilite.txt
  verify-catalog Lance les tests d'invariants du catalogue MongoDB (data/mongodb/tests/)
  explain       Démo des index : EXPLAIN avant / après  -> docs/evidence/explain_demo.txt
  backup        Sauvegarde la base dans backups/
  restore-test  Sauvegarde, restaure dans une base temporaire et compare les volumes
  purge-logs    Lance la purge des logs applicatifs (rétention LOG_RETENTION_DAYS)
  tools         Démarre pgAdmin (http://localhost:5050) et mongo-express (http://localhost:8082)

Aucun mot de passe n'est écrit dans le code : tout vient de secrets/SECRETS.md -> .env
"""
from __future__ import annotations

import base64
import contextlib
import datetime as dt
import io
import json
import os
import re
import secrets as pysecrets
import shlex
import shutil
import signal
import string
import urllib.error
import urllib.parse
import urllib.request
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SECRETS_EXAMPLE = ROOT / "secrets" / "SECRETS.example.md"
SECRETS_FILE = ROOT / "secrets" / "SECRETS.md"
ENV_FILE = ROOT / ".env"
ENV_EXAMPLE = ROOT / ".env.example"
JWT_DIR = ROOT / "secrets" / "jwt"
JWT_PRIVATE = JWT_DIR / "jwt-private.pem"
JWT_PUBLIC = JWT_DIR / "jwt-public.pem"
EVIDENCE = ROOT / "docs" / "evidence"

ROW_RE = re.compile(r"^\|\s*([A-Z][A-Z0-9_]*)\s*\|\s*([^|]*?)\s*\|")
PG_ROLES = {
    "admin": ("POSTGRES_USER", "POSTGRES_PASSWORD"),
    "orders": ("svc_orders", "PG_SVC_ORDERS_PASSWORD"),
    "inventory": ("svc_inventory", "PG_SVC_INVENTORY_PASSWORD"),
    "payments": ("svc_payments", "PG_SVC_PAYMENTS_PASSWORD"),
    "auth": ("svc_auth", "PG_SVC_AUTH_PASSWORD"),
    "catalog": ("svc_catalog", "PG_SVC_CATALOG_PASSWORD"),
    "batch": ("svc_batch", "PG_SVC_BATCH_PASSWORD"),
    "dashboard": ("svc_dashboard", "PG_SVC_DASHBOARD_PASSWORD"),
}

def say(msg: str) -> None:
    print(f"\033[1;34m▶\033[0m {msg}", flush=True)

def fail(msg: str) -> None:
    print(f"\033[1;31m✖ {msg}\033[0m", file=sys.stderr)
    sys.exit(1)

def random_password(n: int = 24) -> str:
    alphabet = string.ascii_letters + string.digits + "-_"
    # Le premier caractère reste alphanumérique : un mot de passe commençant par
    # « - » est pris pour une option par la plupart des outils en ligne de
    # commande (mongosh, mongodump…), ce qui donne des pannes aléatoires.
    debut = pysecrets.choice(string.ascii_letters + string.digits)
    return debut + "".join(pysecrets.choice(alphabet) for _ in range(n - 1))

def parse_secrets(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        m = ROW_RE.match(line.strip())
        if m and m.group(1) != "Variable":
            values[m.group(1)] = m.group(2)
    return values

def load_env() -> dict[str, str]:
    if not ENV_FILE.exists():
        cmd_env()
    env = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            env[k] = v
    return env

def compose(*args: str, check: bool = True, capture: bool = False) -> subprocess.CompletedProcess:
    if not shutil.which("docker"):
        fail("Docker n'est pas installé ou pas dans le PATH (voir README, section Prérequis).")
    return subprocess.run(["docker", "compose", *args], cwd=ROOT, check=check,
                          text=True, capture_output=capture)

def psql_file(sql_path: str, db: str | None = None, out: Path | None = None) -> None:
    env = load_env()
    cmd = ["exec", "-T", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-U", env["POSTGRES_USER"],
           "-d", db or env["POSTGRES_DB"], "-f", sql_path]
    res = compose(*cmd, check=False, capture=True)
    sys.stdout.write(res.stdout)
    sys.stderr.write(res.stderr)
    if out:
        out.write_text(res.stdout, encoding="utf-8")
        say(f"Résultat enregistré dans {out.relative_to(ROOT)}")
    if res.returncode:
        fail("La commande SQL a échoué.")

def wait_postgres(timeout: int = 120) -> None:
    say("Attente de PostgreSQL (healthcheck)…")
    start = time.time()
    while time.time() - start < timeout:
        res = compose("ps", "--format", "{{.Service}} {{.Health}}", "postgres", check=False, capture=True)
        if "healthy" in res.stdout and "unhealthy" not in res.stdout:
            say("PostgreSQL est prêt.")
            return
        time.sleep(2)
    fail("PostgreSQL n'est pas prêt après 120 s : `python market.py status` puis `docker compose logs postgres`.")

def wait_mongo(timeout: int = 120) -> None:
    say("Attente de MongoDB (healthcheck)…")
    start = time.time()
    while time.time() - start < timeout:
        res = compose("ps", "--format", "{{.Service}} {{.Health}}", "mongodb", check=False, capture=True)
        if "healthy" in res.stdout and "unhealthy" not in res.stdout:
            say("MongoDB est prêt.")
            return
        time.sleep(2)
    fail("MongoDB n'est pas prêt après 120 s : `python market.py status` puis `docker compose logs mongodb`.")


def mongosh(*args: str, root: bool = True, check: bool = True, interactive: bool = False) -> subprocess.CompletedProcess:
    """Lance mongosh DANS le conteneur : aucun client à installer sur la machine."""
    env = load_env()
    if root:
        user, password, source = env.get("MONGO_ROOT_USER", "market_admin"), env["MONGO_ROOT_PASSWORD"], "admin"
    else:
        user, password, source = "svc_catalog", env["MONGO_SVC_CATALOG_PASSWORD"], env.get("MONGO_DB", "catalog")
    base = [] if interactive else ["-T"]
    # check=False puis message propre : une CalledProcessError afficherait la
    # ligne de commande complète, donc le mot de passe, dans la console.
    # `--option=valeur` et non `-p valeur` : un mot de passe qui commence par un
    # tiret serait sinon pris pour une option inconnue, et mongosh afficherait son
    # aide puis sortirait en erreur (panne observée en CI, aléatoire : elle ne
    # frappait que les mots de passe tirés au sort commençant par « - »).
    res = compose("exec", *base, "mongodb", "mongosh", "--quiet",
                  f"--username={user}", f"--password={password}",
                  f"--authenticationDatabase={source}",
                  env.get("MONGO_DB", "catalog"), *args, check=False)
    if check and res.returncode:
        fail("La commande MongoDB a échoué (voir le message ci-dessus).")
    return res


def cmd_mongosh() -> None:
    mongosh(root=False, interactive=True)


def cmd_verify_catalog() -> None:
    """Invariants du catalogue MongoDB (pendant de `verify` pour PostgreSQL)."""
    say("Tests d'invariants du catalogue MongoDB…")
    mongosh("/work/tests/verify_catalog.js")


SERVICES = ["auth-service", "stock-service", "payment-service", "orders-service",
            "catalog-service", "gateway", "shop", "dashboard-api"]


def wait_services(timeout: int = 180) -> None:
    """Attend que les 5 API, la gateway, la boutique et le BFF soient `healthy`."""
    say("Attente des services et de la gateway (healthchecks)…")
    start = time.time()
    attendus = set(SERVICES)
    while time.time() - start < timeout:
        res = compose("ps", "--format", "{{.Service}} {{.Health}}", check=False, capture=True)
        etats = dict(l.split(" ", 1) for l in res.stdout.strip().splitlines() if " " in l)
        prets = {s for s in attendus if etats.get(s, "").strip() == "healthy"}
        if prets == attendus:
            say("Les 5 API, la gateway, la boutique et l'API dashboard sont prêtes.")
            return
        time.sleep(3)
    manquants = ", ".join(sorted(attendus - prets))
    fail(f"Services pas prêts après {timeout} s : {manquants}. "
         f"`python market.py status` puis `docker compose logs {manquants.split(', ')[0]}`.")


def cmd_token(account: str = "admin@market.test") -> None:
    """Demande un jeton à la gateway, comme le feront le site et le dashboard.

    Imprime UNIQUEMENT le jeton sur la sortie standard :
        JETON=$(python market.py token analyst@market.test)
    """
    env = load_env()
    comptes = {
        "admin@market.test": "DEMO_ADMIN_PASSWORD",
        "catalog@market.test": "DEMO_CATALOG_PASSWORD",
        "analyst@market.test": "DEMO_ANALYST_PASSWORD",
        "lea.martin@market.test": "DEMO_ANALYST_PASSWORD",
        "logistics@market.test": "DEMO_LOGISTICS_PASSWORD",
        "ops.lead@market.test": "DEMO_LOGISTICS_PASSWORD",
    }
    if account not in comptes:
        fail(f"Compte inconnu : {account}. Comptes de démo : {', '.join(comptes)}.")
    url = f"http://localhost:{env.get('GATEWAY_PORT', '8080')}/v1/auth/login"
    body = json.dumps({"email": account, "password": env[comptes[account]]}).encode()
    req = urllib.request.Request(url, data=body, headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as res:
            payload = json.load(res)
    except urllib.error.HTTPError as err:
        fail(f"Connexion refusée par la gateway ({err.code}) : {err.read().decode()[:200]}")
    except urllib.error.URLError as err:
        fail(f"Gateway injoignable sur {url} ({err.reason}). `python market.py up` d'abord.")
    print(payload["accessToken"])


def cmd_jwt_keys() -> None:
    """Crée la paire RSA qui signe les JWT (auth-service). Clé privée jamais commitée."""
    if JWT_PRIVATE.exists() and JWT_PUBLIC.exists():
        say("secrets/jwt/ : clés de signature déjà présentes.")
        return
    if not shutil.which("openssl"):
        fail("openssl est introuvable : installez-le (Git for Windows le fournit) puis relancez.")
    JWT_DIR.mkdir(parents=True, exist_ok=True)
    subprocess.run(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048",
                    "-out", str(JWT_PRIVATE)], check=True, capture_output=True)
    subprocess.run(["openssl", "rsa", "-in", str(JWT_PRIVATE), "-pubout", "-out", str(JWT_PUBLIC)],
                   check=True, capture_output=True)
    # La clé privée ne doit être lisible que par son propriétaire.
    try:
        JWT_PRIVATE.chmod(0o600)
    except OSError:
        pass
    say("Clés RSA de signature créées dans secrets/jwt/ (ignorées par Git).")


def cmd_secrets() -> None:
    cmd_jwt_keys()
    if SECRETS_FILE.exists():
        add_missing_secrets()
        return
    text = SECRETS_EXAMPLE.read_text(encoding="utf-8")
    text = text.replace("# Secrets du projet Market — MODÈLE", "# Secrets du projet Market — NE PAS COMMITER")
    text = re.sub(r"__GENERATE__", lambda _m: random_password(), text)
    SECRETS_FILE.write_text(text, encoding="utf-8")
    say("secrets/SECRETS.md créé avec des mots de passe aléatoires (fichier ignoré par Git).")

def add_missing_secrets() -> None:
    """Ajoute à SECRETS.md les variables apparues dans le modèle (nouvelle brique).

    Les valeurs déjà en place ne sont jamais touchées : on n'ajoute que ce qui
    manque. Sans cela, ajouter un service (MongoDB, catalogue…) casserait
    `docker compose up` chez les coéquipiers, dont le SECRETS.md serait périmé.
    """
    modele = parse_secrets(SECRETS_EXAMPLE)
    actuels = parse_secrets(SECRETS_FILE)
    manquants = {k: v for k, v in modele.items() if k not in actuels}
    if not manquants:
        say("secrets/SECRETS.md existe déjà et contient toutes les variables du modèle.")
        return
    lignes = ["", f"## Ajouts du {dt.datetime.now():%Y-%m-%d} (nouvelles variables du modèle)", "",
              "| Variable | Valeur | Utilisé par |", "|---|---|---|"]
    for name, value in manquants.items():
        valeur = random_password() if "__GENERATE__" in value else value
        lignes.append(f"| {name} | {valeur} | voir secrets/SECRETS.example.md |")
    with SECRETS_FILE.open("a", encoding="utf-8") as fh:
        fh.write("\n".join(lignes) + "\n")
    say(f"secrets/SECRETS.md complété : {len(manquants)} variable(s) ajoutée(s) ({', '.join(manquants)}).")


def cmd_env() -> None:
    if not SECRETS_FILE.exists():
        cmd_secrets()
    cmd_jwt_keys()
    values = parse_secrets(SECRETS_FILE)
    template = parse_secrets(SECRETS_EXAMPLE)
    missing_minio = {
        key: random_password() if value == "__GENERATE__" else value
        for key, value in template.items()
        if key.startswith("MINIO_") and key not in values
    }
    values.update(missing_minio)
    bad = [k for k, v in values.items() if not v or "__GENERATE__" in v or " " in v]
    if bad:
        fail(f"Valeurs manquantes ou invalides dans SECRETS.md : {', '.join(bad)}")
    if missing_minio:
        with SECRETS_FILE.open("a", encoding="utf-8") as file:
            file.write("\n\n## MinIO — paramètres ajoutés automatiquement\n\n")
            file.write("| Variable | Valeur |\n|---|---|\n")
            for key, value in missing_minio.items():
                file.write(f"| {key} | {value} |\n")
        say("Paramètres MinIO ajoutés à secrets/SECRETS.md.")
    header = ("# Fichier GÉNÉRÉ par `python market.py env` depuis secrets/SECRETS.md — ne pas modifier, ne pas commiter.\n"
              f"# Généré le {dt.datetime.now():%Y-%m-%d %H:%M}\n")
    ENV_FILE.write_text(header + "".join(f"{k}={v}\n" for k, v in values.items()), encoding="utf-8")
    say(f".env généré ({len(values)} variables).")
    write_env_example(template)

def write_env_example(values: dict[str, str]) -> None:
    """Écrit .env.example depuis le modèle versionné, sans aucune valeur."""
    lines = [
        "# Market — modèle de variables d'environnement (fichier VERSIONNÉ, sans aucune valeur).",
        "#",
        "# Ne remplissez pas ce fichier : il est régénéré par `python market.py env`.",
        "# Le vrai .env est produit depuis secrets/SECRETS.md :",
        "#   python market.py secrets   # crée secrets/SECRETS.md (mots de passe aléatoires)",
        "#   python market.py env       # crée .env + met à jour ce modèle",
        "# .env et secrets/SECRETS.md ne sont JAMAIS commités (voir .gitignore).",
        "",
    ]
    lines += [f"{k}=" for k in values]
    ENV_EXAMPLE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    say(f".env.example mis à jour ({len(values)} variables, sans valeurs).")

def cmd_up() -> None:
    cmd_secrets()
    cmd_env()
    say("Démarrage des bases…")
    compose("up", "-d", "postgres", "mongodb")
    wait_postgres()
    wait_mongo()
    start_minio()
    start_kafka()
    cmd_seed()
    say("Construction et démarrage des 5 API, de la gateway, de la boutique et du dashboard…")
    compose("up", "-d", "--build", *SERVICES)
    wait_services()
    # L'observabilité démarre après les services : leurs cibles existent alors
    # déjà, et la première collecte est complète. Tempo avant le collecteur,
    # le collecteur avant Prometheus (qui le scrute).
    say("Démarrage de l'observabilité (Tempo, collecteur OTel, Kafka, Prometheus, Grafana)…")
    compose("up", "-d", "--wait", "--wait-timeout", "180",
            "tempo", "otel-collector", "kafka-exporter", "prometheus", "grafana")
    demarrer_flux()
    env = load_env()
    say("Tout est prêt.")
    print(f"""
   PostgreSQL : localhost:{env.get('POSTGRES_PORT', '5432')}  base `{env['POSTGRES_DB']}`
   MongoDB    : localhost:{env.get('MONGO_PORT', '27017')}  base `{env.get('MONGO_DB', 'catalog')}`
   Identifiants : secrets/SECRETS.md
   Terminal SQL : python market.py psql            (admin)
                  python market.py psql orders     (rôle du service Commandes)
   Terminal Mongo : python market.py mongosh       (rôle svc_catalog)

   GATEWAY (seule entrée des interfaces) : http://localhost:{env.get('GATEWAY_PORT', '8080')}
   BOUTIQUE (site e-commerce client)      : http://localhost:{env.get('SHOP_PORT', '3000')}
   Jeton de démo : JETON=$(python market.py token admin@market.test)
   Exemple       : curl -H "Authorization: Bearer $JETON" \\
                        http://localhost:{env.get('GATEWAY_PORT', '8080')}/v1/orders?limit=2
   Swagger par service (local) : http://localhost:{env.get('AUTH_PORT', '3001')}/docs ·
                  {env.get('ORDERS_PORT', '3002')} · {env.get('STOCK_PORT', '3003')} ·
                  {env.get('PAYMENT_PORT', '3005')} ; GraphQL : http://localhost:{env.get('CATALOG_PORT', '3004')}/graphql
   Tableau de bord Traefik : http://localhost:{env.get('GATEWAY_ADMIN_PORT', '8090')}/dashboard/
   OBSERVABILITÉ : Grafana http://localhost:{env.get('GRAFANA_PORT', '3010')} (identifiants : secrets/SECRETS.md)
                   Prometheus http://localhost:{env.get('PROMETHEUS_PORT', '9090')}
   Traces        : Grafana > Explore > source de données Tempo
   Preuve        : python market.py observability [--alerte | --traces]
   TEMPS RÉEL    : 3 flux Spark en continu — python market.py live --etat
   Tests        : python market.py verify
   Outils       : python market.py tools  -> pgAdmin http://localhost:{env.get('PGADMIN_PORT', '5050')}
                                           mongo-express http://localhost:{env.get('MONGO_EXPRESS_PORT', '8082')}
""")

def cmd_seed(force: bool = False) -> None:
    say("Chargement des données de démonstration (générateur Python)…")
    # --build : le générateur est du CODE versionné (data/generator/). Sans ce
    # drapeau, Compose réutilise l'image existante et une modification du
    # générateur est silencieusement ignorée — les 5 API, elles, sont déjà
    # reconstruites par `up`.
    args = ["run", "--rm", "--build", "seeder"]
    if force:
        args += ["--force"]
    compose(*args)
    seed_mongo(force)


def seed_mongo(force: bool = False) -> None:
    """Charge data/seed/catalog_products.json dans MongoDB (collection catalog.products).

    Le générateur écrit TOUJOURS ce fichier : c'est la source unique des
    product_id, partagée avec PostgreSQL. L'import est idempotent.
    """
    res = compose("ps", "--format", "{{.Service}}", "mongodb", check=False, capture=True)
    if "mongodb" not in res.stdout:
        say("MongoDB n'est pas démarré : catalogue non chargé (python market.py up).")
        return
    wait_mongo()
    say("Chargement du catalogue dans MongoDB…")
    extra = ["--eval", "var FORCE=true"] if force else []
    mongosh(*extra, "/work/scripts/import_catalog.js")

def start_minio() -> None:
    say("Démarrage de MinIO…")
    compose("up", "-d", "--wait", "--wait-timeout", "90", "minio")
    compose("run", "--rm", "--no-deps", "minio-init")
    env = load_env()
    say(f"MinIO : http://127.0.0.1:{env.get('MINIO_CONSOLE_PORT', '9001')} (console)")

def cmd_minio() -> None:
    cmd_env()
    start_minio()

def start_kafka() -> None:
    """Démarre le broker puis crée les topics (idempotent, voir data/kafka/init.sh)."""
    say("Démarrage de Kafka…")
    compose("up", "-d", "--wait", "--wait-timeout", "120", "kafka")
    compose("run", "--rm", "--no-deps", "kafka-init")

def cmd_kafka() -> None:
    cmd_env()
    start_kafka()

def cmd_events(topic: str = "market.orders.events", combien: str = "10") -> None:
    """Lit les premiers messages d'un topic : preuve que les événements circulent."""
    say(f"Lecture de {combien} message(s) au plus, topic {topic}…")
    # Le consommateur en ligne de commande s'arrête sur une TimeoutException
    # quand le topic contient moins de messages que demandé : c'est normal, on
    # ne montre donc ni la trace Java ni un code d'erreur.
    res = compose(
        "exec", "-T", "kafka",
        "/opt/kafka/bin/kafka-console-consumer.sh",
        "--bootstrap-server", "localhost:9092",
        "--topic", topic,
        "--from-beginning",
        "--max-messages", combien,
        "--property", "print.key=true",
        "--property", "key.separator=  |  ",
        "--timeout-ms", "8000",
        check=False, capture=True,
    )
    lignes = [l for l in res.stdout.splitlines() if l.strip()]
    for ligne in lignes:
        print(ligne)
    if not lignes:
        say(f"Aucun message dans {topic} pour l'instant.")
    else:
        say(f"{len(lignes)} message(s) lu(s) (clé  |  enveloppe JSON).")

def _jeton(compte: str = "admin@market.test") -> str:
    """Récupère un jeton sans l'imprimer (cmd_token écrit sur la sortie standard)."""
    sortie = io.StringIO()
    with contextlib.redirect_stdout(sortie):
        cmd_token(compte)
    return sortie.getvalue().strip()

def _outbox_en_attente(table: str = "orders.outbox") -> int:
    """Événements encore non publiés dans une outbox (`orders` ou `inventory`)."""
    env = load_env()
    res = compose("exec", "-T", "postgres", "psql", "-qAt", "-U", env["POSTGRES_USER"],
                  "-d", env["POSTGRES_DB"], "-c",
                  f"SELECT count(*) FROM {table} WHERE published_at IS NULL;",
                  capture=True)
    return int(res.stdout.strip() or 0)

def cmd_outbox_demo() -> None:
    """Démontre que rien ne se perd quand Kafka tombe (motif outbox, volet 4).

    Déroulé : on arrête le broker, on passe une commande (elle doit être
    acceptée), on vérifie que les événements attendent en base, on redémarre le
    broker, et on vérifie que les outbox se sont vidées toutes seules.

    La commande traverse la saga : `orders-service` écrit ses événements dans
    `orders.outbox` et `stock-service` écrit sa réservation dans
    `inventory.outbox`. Les DEUX relais sont donc démontrés d'un coup.
    """
    env = load_env()
    lignes: list[str] = []
    def trace(texte: str) -> None:
        lignes.append(texte)
        print(texte)

    trace(f"Preuve du motif outbox — {dt.datetime.now():%Y-%m-%d %H:%M:%S}")
    trace("")
    trace("1. Arrêt du broker Kafka")
    compose("stop", "kafka")
    trace("   kafka arrêté")

    trace("2. Commande passée PENDANT la panne (par la gateway)")
    jeton = _jeton()
    url = f"http://localhost:{env.get('GATEWAY_PORT', '8080')}/v1/orders"
    corps = json.dumps({
        "customerRef": "CUS-0000001", "channel": "WEB",
        "items": [{"productId": 1, "quantity": 1}],
    }).encode()
    req = urllib.request.Request(url, data=corps, headers={
        "content-type": "application/json",
        "authorization": f"Bearer {jeton}",
        "idempotency-key": f"outbox-demo-{int(time.time())}",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            commande = json.load(res)
            code = res.status
    except urllib.error.HTTPError as err:
        compose("start", "kafka", check=False)
        fail(f"La commande a été refusée ({err.code}) alors qu'elle devait passer : {err.read().decode()[:200]}")
    trace(f"   HTTP {code} — {commande['orderRef']} ({commande['status']})")
    trace("   => la panne de Kafka n'empêche pas de vendre")

    time.sleep(3)
    attente = _outbox_en_attente("orders.outbox")
    attente_stock = _outbox_en_attente("inventory.outbox")
    trace(f"3. Événements en attente dans orders.outbox : {attente}")
    trace(f"   Événements en attente dans inventory.outbox : {attente_stock}")
    if attente == 0 or attente_stock == 0:
        compose("start", "kafka", check=False)
        fail("Aucun événement en attente : le motif outbox n'a pas fonctionné.")

    trace("4. Redémarrage du broker")
    compose("up", "-d", "--wait", "--wait-timeout", "120", "kafka")

    trace("5. Rattrapage des deux relais")
    for _ in range(20):
        time.sleep(3)
        reste = _outbox_en_attente("orders.outbox")
        reste_stock = _outbox_en_attente("inventory.outbox")
        if reste == 0 and reste_stock == 0:
            break
    trace(f"   orders.outbox encore en attente : {reste}")
    trace(f"   inventory.outbox encore en attente : {reste_stock}")
    if reste != 0 or reste_stock != 0:
        fail("Un relais n'a pas rattrapé son retard.")
    trace("   => tous les événements ont été publiés, aucun n'a été perdu")
    trace("")
    trace(f"Topics : {env.get('KAFKA_TOPIC_ORDERS', 'market.orders.events')} "
          f"et {env.get('KAFKA_TOPIC_STOCK', 'market.stock.events')}")
    trace("Livraison « au moins une fois », déduplication par event_id (voir ADR-006).")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "kafka_outbox.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/kafka_outbox.txt")

# ---------------------------------------------------------------------------
# Preuve des droits du dashboard (volet 3 : « API qui exigent une identification »)
# ---------------------------------------------------------------------------
DASHBOARD_CONTRACT = ROOT / "contracts" / "openapi" / "dashboard.v1.yaml"
COMPTES_DEMO = {
    "admin@market.test": "admin",
    "catalog@market.test": "catalog_manager",
    "analyst@market.test": "analyst",
    "logistics@market.test": "logistics",
}


def _roles_du_contrat() -> dict[str, list[str]]:
    """Lit `x-required-roles` du contrat du dashboard, chemin par chemin.

    Lecture volontairement minimale (aucune dépendance à installer pour lancer
    market.py) : le contrat lui-même est validé par Spectral et par
    ci/check-contracts-rbac.sh, et relu au démarrage par dashboard-api.
    """
    attendus: dict[str, list[str]] = {}
    chemin = None
    for ligne in DASHBOARD_CONTRACT.read_text(encoding="utf-8").splitlines():
        if re.match(r"^  /\S+:\s*$", ligne):
            chemin = ligne.strip().rstrip(":")
        elif chemin and "x-required-roles:" in ligne:
            roles = ligne.split("[", 1)[1].split("]", 1)[0] if "[" in ligne else ""
            attendus[chemin] = [r.strip() for r in roles.split(",") if r.strip()]
            chemin = None
    if not attendus:
        fail(f"Aucun x-required-roles lu dans {DASHBOARD_CONTRACT.name} : contrat inattendu.")
    return attendus


def _appel(url: str, jeton: str | None) -> int:
    entetes = {"authorization": f"Bearer {jeton}"} if jeton else {}
    req = urllib.request.Request(url, headers=entetes)
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            return res.status
    except urllib.error.HTTPError as err:
        return err.code
    except urllib.error.URLError as err:
        fail(f"{url} injoignable ({err.reason}). `python market.py up` d'abord.")


def cmd_rbac_demo() -> None:
    """401 sans jeton, 403 au mauvais rôle, 200 au bon : rôle par rôle, route par route.

    Les rôles attendus sont LUS DANS LE CONTRAT : si un droit change dans
    contracts/openapi/dashboard.v1.yaml sans changer le service, cette preuve
    échoue. 503 compte comme « autorisé » : le contrôle de rôle est passé, seul
    le relevé Spark manque encore.
    """
    env = load_env()
    base = f"http://localhost:{env.get('GATEWAY_PORT', '8080')}/api"
    attendus = _roles_du_contrat()
    routes = sorted(r for r in attendus if r.startswith("/v1/"))
    lignes: list[str] = []
    rates: list[str] = []

    def trace(texte: str = "") -> None:
        lignes.append(texte)
        print(texte)

    trace(f"Droits de l'API Dashboard — {dt.datetime.now():%Y-%m-%d %H:%M:%S}")
    trace("Source des droits : contracts/openapi/dashboard.v1.yaml (x-required-roles)")
    trace("")

    trace("1. Sans jeton, et avec un jeton bidon : la gateway répond 401 (ForwardAuth)")
    for route in routes:
        for libelle, jeton in (("sans jeton", None), ("jeton bidon", "pas.un.jeton")):
            code = _appel(base + route, jeton)
            ok = code == 401
            trace(f"   {'PASS' if ok else 'FAIL'}  {route} — {libelle} -> {code} (attendu 401)")
            if not ok:
                rates.append(f"{route} {libelle} -> {code}")

    trace("")
    trace("2. Avec un jeton valide : 403 si le rôle n'est pas dans le contrat, sinon 200")
    for compte, role in COMPTES_DEMO.items():
        jeton = _jeton(compte)
        for route in routes:
            autorise = role in attendus[route]
            code = _appel(base + route, jeton)
            # 503 = relevé Spark pas encore publié ; le contrôle de rôle, lui, est passé.
            ok = (code in (200, 503)) if autorise else (code == 403)
            attendu = "200 ou 503" if autorise else "403"
            trace(f"   {'PASS' if ok else 'FAIL'}  {route} — {role:<16} -> {code} (attendu {attendu})")
            if not ok:
                rates.append(f"{route} {role} -> {code}")

    trace("")
    trace("3. Défense en profondeur : appel DIRECT au service, sans passer par la gateway")
    res = compose("exec", "-T", "gateway", "wget", "-qS", "-O", "-",
                  "http://dashboard-api:8010/v1/dashboard/logistics",
                  check=False, capture=True)
    direct_ok = "401" in res.stderr
    trace(f"   {'PASS' if direct_ok else 'FAIL'}  dashboard-api:8010 sans jeton -> "
          f"{'401 (le service ne fait pas confiance au réseau)' if direct_ok else res.stderr.strip()[:120]}")
    if not direct_ok:
        rates.append("appel direct sans jeton non refusé")

    trace("")
    trace("4. Les refus sont tracés en base (ops.app_logs, rôle svc_dashboard)")
    sql = ("SELECT count(*) FROM ops.app_logs WHERE service = 'dashboard-api' "
           "AND status_code IN (401, 403) AND ts > now() - interval '10 minutes'")
    res = compose("exec", "-T", "postgres", "psql", "-tAX", "-U", env["POSTGRES_USER"],
                  "-d", env["POSTGRES_DB"], "-c", sql, check=False, capture=True)
    traces = res.stdout.strip() or "0"
    trace(f"   {'PASS' if traces.isdigit() and int(traces) > 0 else 'FAIL'}  "
          f"{traces} refus journalisé(s) par dashboard-api depuis 10 minutes")
    if not (traces.isdigit() and int(traces) > 0):
        rates.append("aucun refus journalisé dans ops.app_logs")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "rbac_dashboard.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/rbac_dashboard.txt")
    if rates:
        fail("Contrôle des droits en échec : " + " ; ".join(rates))
    say("401 sans jeton, 403 au mauvais rôle, 200 au bon rôle : conforme au contrat.")


def cmd_lake_run() -> None:
    cmd_secrets()
    cmd_env()
    compose("up", "-d", "postgres")
    wait_postgres()
    psql_file("/docker-entrypoint-initdb.d/11_order_items_updated_at.sql")
    env = load_env()
    has_orders = compose(
        "exec", "-T", "postgres", "psql", "-v", "ON_ERROR_STOP=1",
        "-U", env["POSTGRES_USER"], "-d", env["POSTGRES_DB"], "-Atc",
        "SELECT EXISTS (SELECT 1 FROM orders.orders)",
        capture=True,
    )
    if has_orders.stdout.strip() == "f":
        compose("run", "--rm", "--build", "seeder")
    start_minio()

    jobs = (
        ("postgres_to_raw.py", "all"),
        ("customers_raw_to_staging.py",),
        ("customers_staging_to_curated.py",),
        ("stock_lakehouse.py",),
        ("orders_lakehouse.py",),
        ("order_items_payments_lakehouse.py",),
        ("gross_sales_consumption.py",),
        ("verify_gross_sales.py",),
        # Dernier : il ne publie le relevé du dashboard qu'une fois les ventes
        # rapprochées avec PostgreSQL par le job précédent.
        ("overview_summary.py",),
        # Historique des 30 derniers jours (Vue d'ensemble), depuis les mêmes
        # agrégats rapprochés.
        ("sales_history.py",),
    )
    _spark_batch(jobs)
    # Le catalogue vient en dernier : il mesure la fraîcheur des tables que les
    # jobs ci-dessus viennent de publier.
    cmd_catalog()

def _sans_bruit(sortie: str) -> list[str]:
    """Retire les journaux de Spark et les lignes de construction de l'image.

    Les lignes `26/12/08 17:21:20 INFO …` et `#12 [spark-minio 3/7] …`
    noieraient la preuve : on ne garde que ce que les jobs impriment.
    """
    bruit = re.compile(
        r"^(\d\d/\d\d/\d\d \d\d:\d\d:\d\d |#\d+ |\s*$| ?Compose can now| ?To do so, set COMPOSE_BAKE)"
    )
    return [l for l in sortie.splitlines() if not bruit.match(l)]


def _spark_batch(jobs: tuple, volumes: tuple[str, ...] = (), capture: bool = False):
    """Lance une suite de jobs PySpark dans le conteneur `spark-minio`.

    Pas de `--packages` : les connecteurs PostgreSQL, Delta et Kafka sont
    intégrés à l'image (data/spark/Dockerfile). Rien à télécharger au
    lancement, donc des démos rapides et possibles hors ligne.
    """
    submit = ["/opt/spark/bin/spark-submit", "--master", "local[2]"]
    script = "\n".join(shlex.join([*submit, f"/work/{job}", *args]) for job, *args in jobs)
    montages: list[str] = ["-v", f"{ROOT / 'data/batch/spark'}:/work:ro"]
    for volume in volumes:
        montages += ["-v", volume]
    return compose(
        "run", "--rm", "--build", "--no-deps",
        "-e", "PG_SVC_BATCH_PASSWORD", "-e", "POSTGRES_DB", "-e", "CUSTOMER_EMAIL_SALT",
        *montages,
        "--entrypoint", "/bin/sh", "spark-minio", "-ec", script,
        check=not capture, capture=capture,
    )


def cmd_catalog() -> None:
    """Catalogue de données du Lakehouse (volet 2) : origine, responsable, fraîcheur.

    La description, la source et le responsable de chaque jeu sont écrits à la
    main dans `data/lakehouse/catalog/datasets.json` ; la fraîcheur (version
    Delta, date du dernier commit, nombre de lignes) est **mesurée sur les
    tables**, jamais recopiée. Le job signale aussi les tables Delta publiées
    qui ne sont pas déclarées : le catalogue ne peut pas se périmer en silence.
    """
    cmd_env()
    start_minio()
    res = _spark_batch(
        (("data_catalog.py",),),
        volumes=(f"{ROOT / 'data/lakehouse/catalog'}:/catalogue:ro",),
        capture=True,
    )
    utile = _sans_bruit(res.stdout)
    print("\n".join(utile))
    if res.returncode:
        # Spark écrit ses journaux sur stderr : sans filtrage, la trace Python
        # utile serait poussée hors de l'affichage par mille lignes INFO.
        sys.stderr.write("\n".join(_sans_bruit(res.stderr)[-40:]) + "\n")
        fail("Le catalogue de données n'a pas pu être publié (voir ci-dessus).")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "data_catalog.txt").write_text(
        f"Catalogue de données du Lakehouse — {dt.datetime.now():%Y-%m-%d %H:%M:%S}\n\n"
        "Partie écrite à la main : data/lakehouse/catalog/datasets.json\n"
        "Partie mesurée sur les tables Delta : version, date du dernier commit, lignes\n"
        "Publié dans consumption/catalog/data-catalog.json\n\n"
        + "\n".join(utile) + "\n",
        encoding="utf-8",
    )
    say("Preuve écrite dans docs/evidence/data_catalog.txt")


def cmd_time_travel() -> None:
    """Preuve du time-travel Delta sur une vraie table (volet 2, ADR-004).

    Déroulé : photo de la table `curated/postgres/stock/`, puis un VRAI
    mouvement de stock par l'API (PUT /v1/inventory/{productId} à travers la
    gateway), puis un nouveau passage du batch — et enfin la lecture de la
    version précédente, par numéro **et** par date. Aucune donnée n'est
    fabriquée pour la démonstration : c'est la table que lit le dashboard.
    """
    PRODUIT, ENTREPOT = 1, 1
    cmd_env()
    start_minio()
    lignes: list[str] = []

    def trace(texte: str = "") -> None:
        lignes.append(texte)
        print(texte)

    def batch_stock() -> None:
        """Rejoue l'export PostgreSQL -> raw -> staging -> curated pour le stock."""
        res = _spark_batch(
            (("postgres_to_raw.py", "stock"), ("stock_lakehouse.py",)), capture=True
        )
        if res.returncode:
            # Spark écrit ses journaux sur stderr : sans filtrage, la trace
            # Python utile serait poussée hors de l'affichage.
            sys.stderr.write("\n".join(_sans_bruit(res.stderr)[-40:]) + "\n")
            fail("Le batch de stock a échoué (voir ci-dessus).")

    def photo(titre: str) -> list[str]:
        res = _spark_batch(
            (("time_travel_demo.py", str(PRODUIT), str(ENTREPOT)),), capture=True
        )
        if res.returncode:
            # Spark écrit ses journaux sur stderr : sans filtrage, la trace
            # Python utile serait poussée hors de l'affichage.
            sys.stderr.write("\n".join(_sans_bruit(res.stderr)[-40:]) + "\n")
            fail("La lecture de l'historique Delta a échoué (voir ci-dessus).")
        utile = _sans_bruit(res.stdout)
        trace(titre)
        for l in utile:
            trace("   " + l)
        trace()
        return utile

    env = load_env()
    trace(f"Time-travel Delta — {dt.datetime.now():%Y-%m-%d %H:%M:%S}")
    trace()

    trace("1. Publication d'une version de référence de curated/postgres/stock/")
    batch_stock()
    avant = photo("   État avant le mouvement :")

    trace("2. Mouvement de stock réel, passé par la gateway")
    jeton = _jeton()
    base = f"http://localhost:{env.get('GATEWAY_PORT', '8080')}/v1/inventory/{PRODUIT}"
    lecture = urllib.request.Request(base, headers={"authorization": f"Bearer {jeton}"})
    with urllib.request.urlopen(lecture, timeout=30) as res:
        stock = json.load(res)
    ligne = next(
        (l for l in stock["warehouses"] if l["warehouseId"] == ENTREPOT), None
    )
    if ligne is None:
        fail(f"Le produit {PRODUIT} n'a pas de ligne dans l'entrepôt {ENTREPOT}.")
    nouvelle_quantite = ligne["quantity"] + 25
    corps = json.dumps({
        "warehouseId": ENTREPOT,
        "quantity": nouvelle_quantite,
        "reason": "ADJUSTMENT",
        "reference": f"TIME-TRAVEL-{int(time.time())}",
    }).encode()
    req = urllib.request.Request(base, data=corps, method="PUT", headers={
        "content-type": "application/json",
        "authorization": f"Bearer {jeton}",
        # Verrou optimiste du Stock : on écrit la version qu'on vient de lire.
        # Si quelqu'un d'autre a bougé la ligne entre-temps, le service répond
        # 412 plutôt que d'écraser son mouvement.
        "if-match": str(ligne["version"]),
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            code = res.status
    except urllib.error.HTTPError as err:
        fail(f"Le mouvement de stock a été refusé ({err.code}) : {err.read().decode()[:200]}")
    trace(f"   PUT /v1/inventory/{PRODUIT} -> HTTP {code} : "
          f"{ligne['quantity']} -> {nouvelle_quantite} unités dans l'entrepôt {ENTREPOT}")
    trace()

    trace("3. Nouveau passage du batch : une nouvelle version Delta est écrite")
    batch_stock()
    photo("   État après le mouvement, et lecture de la version précédente :")

    trace("Ce que cela démontre :")
    trace("   - chaque passage du batch ajoute une version à la table Delta, sans écraser")
    trace("     l'histoire : `DESCRIBE HISTORY` les liste toutes ;")
    trace("   - `versionAsOf` et `timestampAsOf` redonnent l'état exact d'avant le mouvement,")
    trace("     sans restaurer de sauvegarde ;")
    trace("   - la table lue est celle du dashboard (curated/postgres/stock/), pas un jeu")
    trace("     fabriqué pour la démonstration.")
    if not any("versionAsOf" in l or "Version précédente" in l for l in avant):
        trace()
        trace("   (La première exécution sur un poste neuf ne montre qu'une version :")
        trace("    relancer la commande pour voir l'historique s'allonger.)")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "time_travel_delta.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/time_travel_delta.txt")


def _effacer_checkpoint(prefixe: str) -> None:
    """Supprime un checkpoint Spark dans MinIO (démonstrations seulement).

    Les identifiants ne passent pas par ici : le conteneur `minio-init` reçoit
    MINIO_ROOT_USER/PASSWORD de docker-compose, qui les lit dans `.env`.
    """
    commande = (
        f'mc alias set lake http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" --path on >/dev/null'
        f' && mc rm -r --force "lake/{prefixe}" || true'
    )
    compose("run", "--rm", "--no-deps", "--entrypoint", "/bin/sh", "minio-init", "-ec", commande,
            check=False, capture=True)
    say(f"Checkpoint {prefixe} effacé : le topic sera relu depuis le début.")

def cmd_stream_stock(mode: str = "") -> None:
    """Flux logistique temps réel : Kafka -> raw -> état courant -> consumption.

    Rattrape tout ce que `stock-service` a publié sur `market.stock.events`,
    puis republie le taux de remplissage des entrepôts lu par l'onglet
    Logistique. Les deux jobs s'arrêtent quand ils ont tout traité
    (`trigger(availableNow=True)`) ; pour les laisser en écoute, voir
    data/streaming/spark-jobs/README.md (argument `continu`).

    Avec `--rejeu`, le checkpoint de l'ingestion est effacé avant de commencer :
    Kafka est relu depuis le début, la zone `raw` reçoit donc chaque mouvement
    une deuxième fois. C'est la preuve de la déduplication — les chiffres
    publiés ne bougent pas d'un pouce (watermark sur `occurred_at` + `event_id`,
    ADR-012).
    """
    cmd_env()
    start_minio()
    start_kafka()
    if mode == "--rejeu":
        _effacer_checkpoint("staging/_checkpoints/stock-kafka-to-raw/")
    elif mode:
        fail(f"Option inconnue : {mode}. Seule option possible : --rejeu")
    jobs = ("stock_kafka_to_raw.py", "stock_stream_current.py")
    submit = ["/opt/spark/bin/spark-submit", "--master", "local[2]"]
    script = "\n".join(shlex.join([*submit, f"/work/{job}"]) for job in jobs)
    res = compose(
        "run", "--rm", "--build", "--no-deps",
        "-v", f"{ROOT / 'data/streaming/spark-jobs'}:/work:ro",
        "--entrypoint", "/bin/sh", "spark-minio", "-ec", script,
        check=False, capture=True,
    )
    utile = _sans_bruit(res.stdout)
    print("\n".join(utile))
    if res.returncode:
        # Spark écrit ses journaux sur stderr : sans filtrage, la trace Python
        # utile serait poussée hors de l'affichage par mille lignes INFO.
        sys.stderr.write("\n".join(_sans_bruit(res.stderr)[-40:]) + "\n")
        fail("Le flux logistique a échoué (voir ci-dessus).")

    # Même chiffre vu depuis PostgreSQL : le flux et la base doivent coïncider.
    env = load_env()
    vue = compose(
        "exec", "-T", "postgres", "psql", "-U", env["POSTGRES_USER"], "-d", env["POSTGRES_DB"],
        "-c", "SELECT warehouse_id, code, units_in_stock, capacity_units, fill_rate_pct, status "
              "FROM inventory.v_warehouse_fill ORDER BY warehouse_id;",
        check=False, capture=True,
    )
    print(vue.stdout)

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "stock_stream_current.txt").write_text(
        f"Flux logistique temps réel — {dt.datetime.now():%Y-%m-%d %H:%M:%S}\n\n"
        "Kafka market.stock.events -> raw/stock-events -> staging/stock-live\n"
        "-> consumption/inventory-current (watermark occurred_at 10 min, dédup event_id)\n\n"
        + "\n".join(utile)
        + "\n\nMême chiffre vu depuis PostgreSQL (inventory.v_warehouse_fill) :\n"
        + vue.stdout,
        encoding="utf-8",
    )
    say("Preuve écrite dans docs/evidence/stock_stream_current.txt")
    say("Taux de remplissage republié : GET /api/v1/dashboard/logistics")

def cmd_stream_orders(mode: str = "") -> None:
    """Flux des commandes : Kafka -> raw -> registre dédoublonné -> relevé horaire.

    Rattrape tout ce que le relais d'outbox d'`orders-service` a publié sur
    `market.orders.events`, puis republie le relevé horaire lu par l'onglet Vue
    d'ensemble (`GET /v1/dashboard/overview/orders`). Les deux jobs s'arrêtent
    quand ils ont tout traité (`trigger(availableNow=True)`) ; pour les laisser
    en écoute, voir data/streaming/spark-jobs/README.md (argument `continu`).

    Le second job rapproche son relevé de PostgreSQL par JDBC, heure par heure :
    un écart sur une heure révolue fait échouer la commande. C'est le parcours
    complet « commande réelle -> Kafka -> Spark -> écran », prouvé à chaque bout.

    Avec `--rejeu`, le checkpoint de l'ingestion est effacé : Kafka est relu
    depuis le début, la zone `raw` reçoit donc chaque événement une deuxième
    fois, et les chiffres publiés ne bougent pas (watermark sur `occurred_at`,
    déduplication `event_id`, registre en insertion seule).
    """
    cmd_env()
    start_minio()
    start_kafka()
    if mode == "--rejeu":
        _effacer_checkpoint("staging/_checkpoints/orders-kafka-to-raw/")
    elif mode:
        fail(f"Option inconnue : {mode}. Seule option possible : --rejeu")

    jobs = ("orders_kafka_to_raw.py", "orders_stream_overview.py")
    submit = ["/opt/spark/bin/spark-submit", "--master", "local[2]"]
    script = "\n".join(shlex.join([*submit, f"/work/{job}"]) for job in jobs)
    res = compose(
        "run", "--rm", "--build", "--no-deps",
        # Le second job rapproche ses chiffres de PostgreSQL : il lui faut le
        # mot de passe du rôle de lecture svc_batch (jamais en dur, lu dans .env).
        "-e", "PG_SVC_BATCH_PASSWORD", "-e", "POSTGRES_DB",
        "-v", f"{ROOT / 'data/streaming/spark-jobs'}:/work:ro",
        # Même requête que le batch pour rapprocher les chiffres du jour.
        "-v", f"{ROOT / 'data/batch/spark/gross_sales_postgres.sql'}:/sql/gross_sales_postgres.sql:ro",
        "--entrypoint", "/bin/sh", "spark-minio", "-ec", script,
        check=False, capture=True,
    )
    utile = _sans_bruit(res.stdout)
    print("\n".join(utile))
    if res.returncode:
        # Spark écrit ses journaux sur stderr : sans filtrage, la trace Python
        # utile serait poussée hors de l'affichage par mille lignes INFO.
        sys.stderr.write("\n".join(_sans_bruit(res.stderr)[-40:]) + "\n")
        fail("Le flux des commandes a échoué (voir ci-dessus).")

    # Le même compte vu depuis PostgreSQL, lisible à l'écran : le job a déjà
    # comparé les deux, cette table est là pour que le jury le voie de ses yeux.
    env = load_env()
    vue = compose(
        "exec", "-T", "postgres", "psql", "-U", env["POSTGRES_USER"], "-d", env["POSTGRES_DB"],
        # Les 12 dernières heures QUI ONT des commandes : le jeu de démonstration
        # s'arrête à la dernière commande passée, pas forcément aujourd'hui.
        "-c", "SELECT date_trunc('hour', created_at) AS heure_paris, COUNT(*) AS commandes, "
              "SUM(total_cents)/100.0 AS ca_eur FROM orders.orders "
              "GROUP BY 1 ORDER BY 1 DESC LIMIT 12;",
        check=False, capture=True,
    )
    print(vue.stdout)

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "stream_orders_overview.txt").write_text(
        f"Flux des commandes en temps réel — {dt.datetime.now():%Y-%m-%d %H:%M:%S}\n\n"
        "Kafka market.orders.events -> raw/order-events -> staging/orders-live\n"
        "-> consumption/overview/orders-hourly (+ orders-hourly.json)\n"
        "watermark occurred_at 10 min, dédup event_id, registre en insertion seule\n\n"
        + "\n".join(utile)
        + "\n\nCommandes du jour vues depuis PostgreSQL (heure de Paris) :\n"
        + vue.stdout,
        encoding="utf-8",
    )
    say("Preuve écrite dans docs/evidence/stream_orders_overview.txt")
    say("Relevé horaire republié : GET /api/v1/dashboard/overview/orders")

def cmd_clics(*args: str) -> None:
    """Fabrique du trafic de boutique sur `market.shop.clicks` (volet 4).

    Le BFF de `ui/shop/` publie les clics d'un vrai visiteur, ce qui ne suffit
    pas pour montrer un cas d'usage : il faut des centaines de sessions. Ce
    conteneur les fabrique, avec une graine fixe — donc le même trafic à chaque
    fois, et un nombre d'abandons annoncé que le flux doit retrouver.

    Options : `--sessions N` (défaut 400), `--debit N` (messages par seconde,
    défaut : aussi vite que possible).
    """
    reglages = {}
    restants = list(args)
    while restants:
        option = restants.pop(0)
        if option == "--sessions" and restants:
            reglages["PRODUCER_SESSIONS"] = restants.pop(0)
        elif option == "--debit" and restants:
            reglages["PRODUCER_RATE"] = restants.pop(0)
        else:
            fail(f"Option inconnue : {option}. Options : --sessions N, --debit N")

    cmd_env()
    start_kafka()
    passe = [arg for cle, valeur in reglages.items() for arg in ("-e", f"{cle}={valeur}")]
    res = compose("run", "--rm", "--build", "--no-deps", *passe, "event-producer",
                  check=False, capture=True)
    # Les lignes de construction d'image de Docker n'ont rien à faire dans une
    # preuve : on ne garde que ce que le simulateur a dit.
    utile = [l for l in res.stdout.splitlines() if not l.startswith("#")]
    print("\n".join(utile))
    if res.returncode:
        sys.stderr.write(res.stderr[-2000:] + "\n")
        fail("Le simulateur de trafic a échoué (voir ci-dessus).")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "clics_simules.txt").write_text(
        f"Trafic de boutique simulé — {dt.datetime.now():%Y-%m-%d %H:%M:%S}\n\n"
        "Le simulateur applique LUI-MÊME la règle de fermeture de Spark (fenêtre de\n"
        "session de 20 min + watermark de 10 min) et annonce le nombre de paniers\n"
        "abandonnés que `python market.py stream-clics` doit retrouver — à comparer\n"
        "avec docs/evidence/stream_clics_usecases.txt.\n\n"
        + "\n".join(utile) + "\n",
        encoding="utf-8",
    )
    say("Preuve écrite dans docs/evidence/clics_simules.txt")
    say("Trafic publié. Ingestion et cas d'usage : `python market.py stream-clics`")


def cmd_fraude(nombre: str = "4") -> None:
    """Provoque un vrai pic de fraude : plusieurs paiements refusés du même client.

    Rien n'est simulé côté données : la commande passe par la gateway, la saga
    s'exécute, `payment-service` refuse au-dessus de 200 € et le stock réservé
    est rendu. Chaque refus publie un `payment_refused` sur
    `market.orders.events` — c'est cette rafale que `shop_stream_usecases.py`
    détecte, par fenêtre glissante et par client.
    """
    try:
        combien = int(nombre)
    except ValueError:
        fail(f"Nombre de tentatives invalide : {nombre}")
    if combien < 1:
        fail("Il faut au moins une tentative.")

    cmd_env()
    env = load_env()
    base = f"http://localhost:{env.get('GATEWAY_PORT', '8080')}"
    jeton = _jeton()

    def appel(chemin: str, corps: dict, entetes: dict | None = None) -> tuple[int, dict]:
        req = urllib.request.Request(
            base + chemin, data=json.dumps(corps).encode(),
            headers={"content-type": "application/json",
                     "authorization": f"Bearer {jeton}", **(entetes or {})},
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return res.status, json.load(res)
        except urllib.error.HTTPError as err:
            brut = err.read().decode()
            try:
                return err.code, json.loads(brut)
            except json.JSONDecodeError:
                return err.code, {"detail": brut[:200]}

    # Le produit le plus cher du catalogue, pour dépasser les 200 € avec le
    # moins d'unités possible : la réservation de stock doit réussir, sinon la
    # saga s'arrête AVANT le paiement et il n'y a pas de refus à détecter.
    requete = {"query": "{ searchProducts(limit: 50) { items { productId priceCents } } }"}
    statut, reponse = appel("/graphql", requete)
    articles = (reponse.get("data") or {}).get("searchProducts", {}).get("items") or []
    if statut != 200 or not articles:
        fail(f"Catalogue injoignable ({statut}) : {str(reponse)[:200]}")
    produit = max(articles, key=lambda p: p["priceCents"])
    quantite = max(1, 20001 // produit["priceCents"] + 1)
    prix = produit["priceCents"] * quantite
    say(f"Produit {produit['productId']} x{quantite} = {prix / 100:.2f} € "
        "(au-dessus de la limite de 200 € de payment-service)")

    client = "CUS-0000001"
    lignes = [f"Pic de fraude — {dt.datetime.now():%Y-%m-%d %H:%M:%S}", ""]
    refus = 0
    for essai in range(1, combien + 1):
        statut, corps = appel(
            "/v1/orders",
            {"customerRef": client, "channel": "WEB",
             "items": [{"productId": produit["productId"], "quantity": quantite}]},
            # Une clé d'idempotence DIFFÉRENTE à chaque essai : on veut bien
            # quatre tentatives distinctes, pas quatre fois la même réponse.
            {"idempotency-key": f"fraude-{int(time.time())}-{essai}"},
        )
        statut_commande = corps.get("status", "?")
        raison = corps.get("failureReason") or corps.get("detail", "")
        refus += statut_commande == "PAYMENT_FAILED"
        ligne = (f"{essai}. {corps.get('orderRef', '—')} -> HTTP {statut} "
                 f"{statut_commande} {raison}")
        lignes.append(ligne)
        print(ligne)

    lignes += ["", f"{refus} refus de paiement pour {client} en moins d'une minute."]
    if refus < 3:
        fail(f"Seulement {refus} refus : le seuil du cas d'usage (3) n'est pas atteint.")
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "pic_de_fraude.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/pic_de_fraude.txt")
    say("Détection : `python market.py stream-orders` puis `python market.py stream-clics`")


def cmd_stream_clics(mode: str = "") -> None:
    """Flux de la boutique : clics -> raw -> sessions -> panier abandonné et pic de fraude.

    Deux jobs : l'ingestion `clicks_kafka_to_raw.py` (qui publie aussi le suivi
    du flux : messages/s, retard, messages hors contrat) puis
    `shop_stream_usecases.py`, qui referme les **fenêtres de session** et publie
    les deux cas d'usage du volet 4 (`GET /v1/dashboard/shop-activity`).

    Avec `--rejeu`, le checkpoint de l'ingestion est effacé : Kafka est relu
    depuis le début, la zone `raw` reçoit chaque clic une deuxième fois, et les
    chiffres ne bougent pas (watermark, déduplication `event_id`, sessions
    écrites par MERGE puis relevé recalculé).
    """
    cmd_env()
    start_minio()
    start_kafka()
    if mode == "--rejeu":
        _effacer_checkpoint("staging/_checkpoints/clicks-kafka-to-raw/")
    elif mode:
        fail(f"Option inconnue : {mode}. Seule option possible : --rejeu")

    jobs = ("clicks_kafka_to_raw.py", "shop_stream_usecases.py")
    submit = ["/opt/spark/bin/spark-submit", "--master", "local[2]"]
    script = "\n".join(shlex.join([*submit, f"/work/{job}"]) for job in jobs)
    res = compose(
        "run", "--rm", "--build", "--no-deps",
        "-v", f"{ROOT / 'data/streaming/spark-jobs'}:/work:ro",
        "--entrypoint", "/bin/sh", "spark-minio", "-ec", script,
        check=False, capture=True,
    )
    utile = _sans_bruit(res.stdout)
    print("\n".join(utile))
    if res.returncode:
        sys.stderr.write("\n".join(_sans_bruit(res.stderr)[-40:]) + "\n")
        fail("Le flux de la boutique a échoué (voir ci-dessus).")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "stream_clics_usecases.txt").write_text(
        f"Flux de la boutique en temps réel — {dt.datetime.now():%Y-%m-%d %H:%M:%S}\n\n"
        "Kafka market.shop.clicks -> raw/click-events -> staging/shop-sessions\n"
        "-> consumption/overview/shop-activity.json (+ stream-health/clics.json)\n"
        "fenêtre de SESSION 20 min, watermark occurred_at 10 min, dédup event_id\n\n"
        + "\n".join(utile) + "\n",
        encoding="utf-8",
    )
    say("Preuve écrite dans docs/evidence/stream_clics_usecases.txt")
    say("Cas d'usage republiés : GET /api/v1/dashboard/shop-activity")
    say("Suivi du flux : GET /api/v1/dashboard/stream")

# ---------------------------------------------------------------------------
# Observabilité (volet 3) : preuve que la plateforme est mesurée
# ---------------------------------------------------------------------------
def _prometheus(chemin: str, requete: str | None = None) -> dict:
    """Interroge l'API HTTP de Prometheus, publiée sur 127.0.0.1 uniquement."""
    env = load_env()
    url = f"http://127.0.0.1:{env.get('PROMETHEUS_PORT', '9090')}/api/v1/{chemin}"
    if requete:
        url += "?query=" + urllib.parse.quote(requete)
    with urllib.request.urlopen(url, timeout=15) as res:
        return json.load(res)


def _demonstration_alerte(trace, service: str = "payment-service", patience: int = 180) -> None:
    """Coupe un service et attend que l'alerte passe réellement à `firing`.

    Une règle d'alerte qu'on n'a jamais vue se déclencher n'est pas une preuve.
    Le service est TOUJOURS relancé, même si l'attente échoue.
    """
    trace(f"4. Alerte en direct : on arrête {service}")
    compose("stop", service, check=False, capture=True)
    try:
        etat = "inconnu"
        for _ in range(patience // 10):
            time.sleep(10)
            regles = [
                regle
                for groupe in _prometheus("rules")["data"]["groups"]
                for regle in groupe["rules"]
                if regle["name"] == "ServiceInjoignable"
            ]
            etat = regles[0].get("state", "inconnu") if regles else "absente"
            if etat == "firing":
                break
        trace(f"   état de la règle ServiceInjoignable : {etat}")
        if etat != "firing":
            fail("L'alerte ne s'est pas déclenchée : vérifier Prometheus.")
        for alerte in _prometheus("alerts")["data"]["alerts"]:
            trace(f"   {alerte['labels'].get('severity', '?').upper()} — "
                  f"{alerte['annotations']['summary']}")
        trace("   => la règle est passée de inactive à pending puis firing, toute seule")
    finally:
        compose("start", service, check=False, capture=True)
        trace(f"   {service} relancé")
    trace()


def _tempo(chemin: str) -> dict:
    """Interroge Tempo *à travers Grafana*.

    Tempo ne publie aucun port sur la machine (il ne doit être joignable que du
    réseau Docker) : on passe par le mandataire de source de données de
    Grafana. Effet de bord utile — si cet appel répond, c'est que Grafana sait
    vraiment parler à Tempo, pas seulement qu'un fichier de provisioning existe.
    """
    env = load_env()
    url = f"http://127.0.0.1:{env.get('GRAFANA_PORT', '3010')}/api/datasources/proxy/uid/tempo/{chemin}"
    identifiants = f"{env['GRAFANA_ADMIN_USER']}:{env['GRAFANA_ADMIN_PASSWORD']}".encode()
    req = urllib.request.Request(url, headers={
        "authorization": "Basic " + base64.b64encode(identifiants).decode(),
    })
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.load(res)


def _demonstration_traces(trace) -> None:
    """Fait passer une vraie requête et retrouve sa trace dans Tempo.

    Le parcours choisi est la **saga de commande** : c'est celui qui traverse le
    plus de services (gateway -> commandes -> catalogue, stock, paiement). Une
    trace qui ne contiendrait qu'un seul service ne prouverait rien.
    """
    env = load_env()
    trace("4. Traces OpenTelemetry : une requête réelle, suivie de bout en bout")

    jeton = _jeton()
    url = f"http://localhost:{env.get('GATEWAY_PORT', '8080')}/v1/orders"
    corps = json.dumps({
        "customerRef": "CUS-0000001", "channel": "WEB",
        "items": [{"productId": 1, "quantity": 1}],
    }).encode()
    req = urllib.request.Request(url, data=corps, headers={
        "content-type": "application/json",
        "authorization": f"Bearer {jeton}",
        "idempotency-key": f"traces-demo-{int(time.time())}",
    })
    debut = dt.datetime.now(dt.timezone.utc)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            commande = json.load(res)
    except urllib.error.HTTPError as err:
        fail(f"La commande de démonstration a été refusée ({err.code}) : {err.read().decode()[:200]}")
    trace(f"   POST /v1/orders -> {commande['orderRef']} ({commande['status']})")

    def depouiller(detail: dict) -> tuple[dict[str, int], list[tuple[str, str, float]]]:
        """Compte les spans par service et relève la durée de chacun."""
        services: dict[str, int] = {}
        operations: list[tuple[str, str, float]] = []
        for lot in detail.get("batches", []):
            nom = next(
                (a["value"].get("stringValue") for a in lot["resource"]["attributes"]
                 if a["key"] == "service.name"),
                "?",
            )
            for portee in lot.get("scopeSpans", []):
                for span in portee.get("spans", []):
                    services[nom] = services.get(nom, 0) + 1
                    duree = (int(span["endTimeUnixNano"]) - int(span["startTimeUnixNano"])) / 1e6
                    operations.append((nom, span.get("name", "?"), duree))
        return services, operations

    def candidates() -> list[dict]:
        """Traces de `orders-service` commencées APRÈS notre appel."""
        try:
            resultats = _tempo(
                "api/search?" + urllib.parse.urlencode({
                    "tags": 'service.name="orders-service"',
                    "start": int(debut.timestamp()) - 60,
                    "end": int(dt.datetime.now(dt.timezone.utc).timestamp()) + 60,
                    "limit": "20",
                })
            ).get("traces") or []
        except urllib.error.URLError:
            return []
        plancher = int(debut.timestamp() * 1e9)
        return [r for r in resultats if int(r.get("startTimeUnixNano", 0)) >= plancher]

    # Les spans partent par lots (2 s côté collecteur) et chaque service envoie
    # les siens de son côté : la trace se complète pendant quelques secondes
    # APRÈS la réponse HTTP. On relit donc jusqu'à ce qu'elle cesse de grossir,
    # sinon on afficherait une trace tronquée et on accuserait à tort un
    # service de ne pas être instrumenté.
    #
    # Les sondes `/health` et les connexions TCP produisent elles aussi des
    # traces : parmi les candidates, on garde celle qui porte le plus de spans,
    # c'est-à-dire la saga complète et non un battement de cœur.
    trouvee, services, operations = None, {}, []
    for _ in range(12):
        time.sleep(3)
        meilleures = []
        for candidate in candidates():
            noms, ops = depouiller(_tempo(f"api/traces/{candidate['traceID']}"))
            meilleures.append((sum(noms.values()), candidate, noms, ops))
        if not meilleures:
            continue
        total, candidate, noms, ops = max(meilleures, key=lambda m: m[0])
        if trouvee is not None and total <= sum(services.values()):
            break
        trouvee, services, operations = candidate, noms, ops
    if not trouvee:
        fail("Aucune trace trouvée dans Tempo : vérifier otel-collector et OTEL_ENABLED.")

    trace(f"   trace {trouvee['traceID']}")
    trace(f"   {sum(services.values())} spans, {len(services)} service(s) traversé(s) :")
    for nom, nombre in sorted(services.items(), key=lambda kv: -kv[1]):
        trace(f"      {nom:<20} {nombre} span(s)")
    trace("   Les opérations les plus longues de cette requête :")
    for nom, operation, duree in sorted(operations, key=lambda o: -o[2])[:6]:
        trace(f"      {duree:8.1f} ms  {nom} — {operation}")
    if len(services) < 2:
        fail("La trace ne traverse qu'un service : la propagation du contexte est cassée.")
    trace("   => une seule requête, un seul identifiant de trace, plusieurs services :")
    trace("      c'est la propagation du contexte (en-tête `traceparent`) qui le permet.")
    trace()


def cmd_observability(mode: str = "") -> None:
    """Montre ce que la plateforme mesure : cibles collectées, règles d'alerte, chiffres.

    Tout vient de Prometheus, qui scrute les `/metrics` des services : aucune
    valeur n'est recopiée à la main dans cette sortie.

    Avec `--alerte`, la commande coupe `payment-service` et attend que l'alerte
    `ServiceInjoignable` se déclenche vraiment (environ 90 s), puis le relance.

    Avec `--traces`, elle passe une vraie commande par la gateway et retrouve sa
    trace dans Tempo : un seul identifiant, plusieurs services traversés.
    """
    if mode and mode not in {"--alerte", "--traces"}:
        fail(f"Option inconnue : {mode}. Options possibles : --alerte, --traces")
    cmd_env()
    say("Démarrage de la chaîne d'observabilité…")
    compose("up", "-d", "--wait", "--wait-timeout", "180",
            "tempo", "otel-collector", "kafka-exporter", "prometheus", "grafana")

    env = load_env()
    lignes: list[str] = []
    def trace(texte: str = "") -> None:
        lignes.append(texte)
        print(texte)

    trace(f"Observabilité — {dt.datetime.now():%Y-%m-%d %H:%M:%S}")
    trace()

    trace("1. Cibles collectées par Prometheus (observability/prometheus/prometheus.yml)")
    cibles = _prometheus("targets")["data"]["activeTargets"]
    manquantes = [c for c in cibles if c["health"] != "up"]
    for cible in sorted(cibles, key=lambda c: c["labels"].get("service", "")):
        nom = cible["labels"].get("service", cible["labels"]["job"])
        detail = f"  ({cible.get('lastError', '')[:60]})" if cible["health"] != "up" else ""
        trace(f"   {cible['health'].upper():6} {nom}{detail}")
    if manquantes:
        fail(f"{len(manquantes)} cible(s) injoignable(s) : la collecte est incomplète.")
    trace(f"   => {len(cibles)} cibles, toutes collectées")
    trace()

    trace("2. Règles d'alerte chargées (observability/prometheus/rules/)")
    groupes = _prometheus("rules")["data"]["groups"]
    declenchees = 0
    for groupe in groupes:
        for regle in groupe["rules"]:
            etat = regle.get("state", "inactive")
            declenchees += etat == "firing"
            trace(f"   {etat.upper():8} {regle['name']}  [{groupe['name']}]")
    trace(f"   => {sum(len(g['rules']) for g in groupes)} règles, {declenchees} déclenchée(s)")
    trace()

    trace("3. Quelques chiffres mesurés en direct")
    mesures = (
        ("services joignables", 'count(up{job=~"services|dashboard-api|gateway"} == 1)', ""),
        ("requêtes/s (toutes API)", "sum(rate(http_request_duration_seconds_count[5m]))", " req/s"),
        ("p95 le plus lent", "max(histogram_quantile(0.95, sum by (service, le) "
                             "(rate(http_request_duration_seconds_bucket[5m]))))", " s"),
        ("refus 401/403 cumulés", "sum(auth_denied_total)", ""),
        ("événements en attente (outbox)", "sum(outbox_pending_events)", ""),
        ("circuits ouverts", "sum(circuit_breaker_state == 1) or vector(0)", ""),
    )
    for libelle, requete, unite in mesures:
        resultat = _prometheus("query", requete)["data"]["result"]
        valeur = float(resultat[0]["value"][1]) if resultat else 0.0
        trace(f"   {libelle:32} {valeur:,.2f}{unite}".replace(",", " "))
    trace()
    if mode == "--alerte":
        _demonstration_alerte(trace)
    if mode == "--traces":
        _demonstration_traces(trace)
    trace(f"Grafana : http://localhost:{env.get('GRAFANA_PORT', '3010')} — trois tableaux de bord "
          "(« santé des services », « temps réel », « traces et flux Kafka »)")
    trace("Les traces se lisent dans Grafana > Explore > source de données Tempo.")
    trace("Sources de données et tableaux de bord sont provisionnés par observability/grafana/.")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "observabilite.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/observabilite.txt")

def cmd_down() -> None:
    compose("--profile", "tools", "--profile", "live", "down")

def cmd_reset() -> None:
    answer = input("Supprimer TOUTES les données locales (volumes Docker) ? [oui/non] ")
    if answer.strip().lower() not in {"oui", "o", "yes", "y"}:
        say("Annulé.")
        return
    compose("--profile", "tools", "--profile", "live", "down", "-v")
    cmd_up()

def cmd_status() -> None:
    compose("--profile", "tools", "--profile", "live", "ps")

def cmd_psql(role: str = "admin") -> None:
    if role not in PG_ROLES:
        fail(f"Rôle inconnu : {role}. Choix : {', '.join(PG_ROLES)}")
    env = load_env()
    user_key, pwd_key = PG_ROLES[role]
    user = env[user_key] if role == "admin" else user_key
    subprocess.run(["docker", "compose", "exec", "-e", f"PGPASSWORD={env[pwd_key]}", "postgres",
                    "psql", "-h", "localhost", "-U", user, "-d", env["POSTGRES_DB"]], cwd=ROOT)

def cmd_verify() -> None:
    psql_file("/work/tests/verify.sql", out=EVIDENCE / "verify_postgres.txt")
    # Atomicité d'une commande : une transaction partiellement écrite doit
    # disparaître en entier. C'est un comportement, pas un invariant de schéma,
    # d'où un fichier de preuve distinct.
    say("Atomicité d'une commande (tout ou rien)…")
    psql_file("/work/tests/order_rollback.sql", out=EVIDENCE / "order_rollback.txt")

def cmd_explain() -> None:
    psql_file("/work/sql/explain_demo.sql", out=EVIDENCE / "explain_demo.txt")

def cmd_backup() -> None:
    compose("exec", "-T", "postgres", "sh", "/work/scripts/backup.sh")

def _restore_test(service: str, shell: str, preuve: str, libelle: str) -> bool:
    """Lance le script de restauration d'une base et enregistre sa sortie."""
    say(f"Test de restauration {libelle}…")
    res = compose("exec", "-T", service, shell, "/work/scripts/restore_test.sh",
                  check=False, capture=True)
    sys.stdout.write(res.stdout)
    sys.stderr.write(res.stderr)
    (EVIDENCE / preuve).write_text(res.stdout, encoding="utf-8")
    say(f"Preuve écrite dans docs/evidence/{preuve}")
    return res.returncode == 0


def cmd_restore_test() -> None:
    """Sauvegarde ET restauration vérifiées des DEUX bases (volet 1).

    Les deux tests sont lancés même si le premier échoue : on veut savoir si
    l'une des deux restaurations est cassée, pas seulement la première.
    """
    pg = _restore_test("postgres", "sh", "restore_test.txt", "PostgreSQL")
    mongo_ok = _restore_test("mongodb", "bash", "restore_test_mongo.txt", "MongoDB")
    rates = [nom for nom, ok in (("PostgreSQL", pg), ("MongoDB", mongo_ok)) if not ok]
    if rates:
        fail(f"Test de restauration en échec : {', '.join(rates)}.")

def cmd_purge_logs() -> None:
    env = load_env()
    compose("exec", "-T", "postgres", "psql", "-U", env["POSTGRES_USER"], "-d", env["POSTGRES_DB"], "-c",
            f"SELECT * FROM ops.purge_logs({int(env.get('LOG_RETENTION_DAYS', '14'))});")

def _python_des_tests(dossier: Path) -> str:
    """Un Python qui a pytest et PyYAML, sans toucher au Python du système.

    Le Python courant s'il les a déjà ; sinon un environnement virtuel créé
    une fois dans `ci/tests/e2e/.venv`. Installer avec `pip` dans le Python du
    système est refusé sur Debian/Ubuntu récents (« externally-managed-environment »).
    """
    verif = subprocess.run([sys.executable, "-c", "import pytest, yaml"],
                           capture_output=True, text=True)
    if verif.returncode == 0:
        return sys.executable
    venv = dossier / ".venv"
    python = venv / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not python.exists():
        say("Création d'un environnement Python pour les tests (une seule fois)…")
        subprocess.run([sys.executable, "-m", "venv", str(venv)], check=True)
    if subprocess.run([str(python), "-c", "import pytest, yaml"], capture_output=True).returncode != 0:
        say("Installation de pytest et PyYAML dans ci/tests/e2e/.venv…")
        subprocess.run([str(python), "-m", "pip", "install", "--quiet",
                        "--disable-pip-version-check", "pytest", "pyyaml"], check=True)
    return str(python)


def cmd_e2e(*args: str) -> None:
    """Tests de bout en bout : la plateforme entière, vue de ses deux portes.

    Rien n'est simulé — ni service, ni base. La suite parle à la gateway et à
    la boutique comme le ferait un navigateur, et vérifie ce qu'aucun test
    unitaire ne peut voir : la saga qui rend le stock quand le paiement refuse,
    le 401 de la gateway, le 403 de chaque service, les onglets servis selon le
    rôle.

    Les arguments sont transmis à pytest (`python market.py e2e test_saga.py`,
    `python market.py e2e -k rbac`).
    """
    dossier = ROOT / "ci" / "tests" / "e2e"
    # pytest est appelé directement, et non `run.sh` : cette commande doit
    # marcher aussi sur Windows, où il n'y a pas de bash.
    python = _python_des_tests(dossier)
    res = subprocess.run([python, "-m", "pytest", "-q", "-ra", *args],
                         cwd=dossier, text=True, capture_output=True)
    sys.stdout.write(res.stdout)
    sys.stderr.write(res.stderr)
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "e2e.txt").write_text(res.stdout, encoding="utf-8")
    say("Preuve écrite dans docs/evidence/e2e.txt")
    if res.returncode != 0:
        fail("Des tests de bout en bout ont échoué (voir ci-dessus).")


def cmd_ui(*args: str) -> None:
    """Parcours visuels de l'interface, dans un vrai Chrome (Playwright).

    Ouvre la vitrine puis les cinq onglets avec CHAQUE rôle, capture chaque
    page en entier dans `ci/tests/ui/captures/`, et échoue si une page écrit
    une erreur dans la console ou si une requête part en échec. Les refus 403
    des onglets interdits, eux, sont ATTENDUS : c'est la démonstration du
    contrôle côté serveur.

    La plateforme doit tourner (`python market.py up`). Playwright réutilise le
    Chrome installé sur la machine : rien à télécharger.
    """
    dossier = ROOT / "ci" / "tests" / "ui"
    if not (dossier / "node_modules").exists():
        say("Installation de Playwright (une seule fois)…")
        subprocess.run(["npm", "install"], cwd=dossier, check=True)
    # Les étapes de la répétition (repetition.spec.ts) ont besoin du terminal :
    # elles ne tournent que par `python market.py demo --repetition`.
    res = subprocess.run(["npx", "playwright", "test", "parcours.spec.ts", *args],
                         cwd=dossier, text=True)
    if res.returncode != 0:
        fail("Des parcours visuels ont échoué (voir ci-dessus).")
    say(f"Captures écrites dans {dossier / 'captures'}")


def cmd_tools() -> None:
    cmd_env()
    compose("--profile", "tools", "up", "-d", "pgadmin", "mongo-express")
    env = load_env()
    say(f"pgAdmin : http://localhost:{env.get('PGADMIN_PORT', '5050')} (identifiants dans secrets/SECRETS.md)")
    say(f"mongo-express : http://localhost:{env.get('MONGO_EXPRESS_PORT', '8082')} "
        f"(utilisateur {env.get('MONGO_EXPRESS_USER', 'market')})")

# ---------------------------------------------------------------------------
# Circuit breaker montré ouvert (volet 3)
# ---------------------------------------------------------------------------
# Produit bien approvisionné : la démonstration ne doit pas échouer sur une
# rupture, ni l'épuiser. Les commandes refusées ne consomment rien (la saga rend
# le stock) ; seule la dernière, après refermeture, en prend une unité.
PRODUIT_CIRCUIT = 261


def _etat_circuits() -> dict:
    """État des circuits d'orders-service, lu sur sa route /ready (non routée par la gateway)."""
    script = ("fetch('http://localhost:'+(process.env.PORT||3000)+'/ready')"
              ".then(r=>r.json()).then(j=>console.log(JSON.stringify(j.checks.circuits)))")
    res = compose("exec", "-T", "orders-service", "node", "-e", script, check=False, capture=True)
    try:
        return json.loads(res.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return {}


def _requete_gateway(methode: str, chemin: str, jeton: str, corps: dict | None = None,
                     entetes: dict | None = None) -> tuple[int, dict, float]:
    """(code HTTP, corps JSON, durée en ms) — un 4xx/5xx est une réponse, pas une exception."""
    port = load_env().get("GATEWAY_PORT", "8080")
    requete = urllib.request.Request(
        f"http://localhost:{port}{chemin}", method=methode,
        data=json.dumps(corps).encode() if corps is not None else None,
        headers={"Authorization": f"Bearer {jeton}", "content-type": "application/json",
                 **(entetes or {})},
    )
    debut = time.perf_counter()
    try:
        with urllib.request.urlopen(requete, timeout=60) as reponse:
            code, brut = reponse.status, reponse.read()
    except urllib.error.HTTPError as erreur:
        code, brut = erreur.code, erreur.read()
    duree = (time.perf_counter() - debut) * 1000
    try:
        return code, json.loads(brut or b"{}"), duree
    except ValueError:
        return code, {"detail": brut.decode(errors="replace")[:200]}, duree


def _jauge_circuit(dependance: str = "payment-service") -> str:
    try:
        resultat = _prometheus("query", f'circuit_breaker_state{{dependency="{dependance}"}}')
        valeurs = [r["value"][1] for r in resultat["data"]["result"]]
        return valeurs[0] if valeurs else "absente"
    except (urllib.error.URLError, KeyError, IndexError):
        return "Prometheus injoignable"


def cmd_circuit() -> None:
    """Le circuit breaker d'orders-service, ouvert puis refermé, en direct.

    1. état initial (circuits fermés) et stock du produit commandé ;
    2. payment-service est ARRÊTÉ ;
    3. des commandes passent par la gateway : les premières échouent après les
       nouvelles tentatives (retry + backoff), puis le circuit S'OUVRE et les
       suivantes sont refusées en quelques millisecondes, sans même appeler le
       paiement (503 + Retry-After) ;
    4. le circuit est lu ouvert sur /ready et dans Prometheus, et le stock est
       inchangé : la saga a rendu chaque réservation ;
    5. payment-service redémarre ; passé `CIRCUIT_RESET_TIMEOUT_MS`, un appel
       d'essai (semi-ouvert) réussit, le circuit se REFERME et la commande est payée.
    """
    cmd_env()
    lignes: list[str] = []

    def trace(texte: str = "") -> None:
        print(texte, flush=True)
        lignes.append(texte)

    jeton = _jeton("admin@market.test")
    _, stock, _ = _requete_gateway("GET", f"/v1/inventory/{PRODUIT_CIRCUIT}", jeton)
    disponible_avant = stock.get("available")

    trace(f"Circuit breaker d'orders-service — {dt.datetime.now():%Y-%m-%d %H:%M:%S}")
    trace("Réglages : ouverture à 50 % d'échecs dès 3 appels, essai de refermeture après 10 s,")
    trace("2 nouvelles tentatives avec backoff exponentiel + jitter, bulkhead à 10 appels simultanés")
    trace("(services/orders-service/src/clients/httpClient.ts, variables CIRCUIT_* et HTTP_*).")
    trace()
    trace(f"1. État initial : circuits {_etat_circuits()} ; produit {PRODUIT_CIRCUIT} : "
          f"{disponible_avant} disponible(s)")

    trace("2. Arrêt de payment-service")
    compose("stop", "payment-service", capture=True)
    try:
        # On commande jusqu'à voir le circuit ouvert, puis trois fois encore pour
        # montrer le refus immédiat. Pas un nombre fixe : avec du trafic en même
        # temps (`trafic` pendant la démo), les succès d'avant la panne restent
        # dans la fenêtre du circuit et retardent son ouverture de quelques appels.
        trace("3. Commandes par la gateway, paiement coupé, jusqu'à l'ouverture du circuit :")
        apres_ouverture = 0
        for numero in range(1, 16):
            if apres_ouverture >= 3:
                break
            code, corps, duree = _requete_gateway(
                "POST", "/v1/orders", jeton,
                {"customerRef": "CUS-0000001", "items": [{"productId": PRODUIT_CIRCUIT, "quantity": 1}]},
                {"Idempotency-Key": f"circuit-{int(time.time())}-{numero}"},
            )
            trace(f"   commande {numero} : HTTP {code} en {duree:6.0f} ms | circuit "
                  f"{corps.get('circuitState', '?'):<6} | {corps.get('detail', corps.get('status', ''))}")
            if corps.get("circuitState") == "open" or _etat_circuits().get("payment") == "open":
                apres_ouverture += 1
        etat = _etat_circuits()
        trace(f"4. Circuits vus par orders-service (/ready) : {etat}")
        if etat.get("payment") != "open":
            raise RuntimeError("le circuit vers payment-service ne s'est pas ouvert")
        # Prometheus collecte toutes les 15 s : on attend que la jauge le voie.
        for _ in range(12):
            jauge = _jauge_circuit()
            if jauge == "1":
                break
            time.sleep(5)
        trace(f"   Prometheus : circuit_breaker_state{{dependency=\"payment-service\"}} = {jauge} "
              "(1 = ouvert ; l'alerte CircuitOuvert se déclenche au bout de 30 s)")
        _, stock, _ = _requete_gateway("GET", f"/v1/inventory/{PRODUIT_CIRCUIT}", jeton)
        trace(f"   Stock du produit {PRODUIT_CIRCUIT} : {stock.get('available')} disponible(s) "
              f"(avant : {disponible_avant}) — la saga a rendu chaque réservation")
    finally:
        trace("5. Redémarrage de payment-service")
        compose("up", "-d", "--wait", "--wait-timeout", "120", "payment-service", capture=True)

    # Le circuit reste ouvert CIRCUIT_RESET_TIMEOUT_MS (10 s) après la dernière
    # ouverture : un appel avant ce délai serait encore refusé sans essai.
    time.sleep(12)
    code, corps, duree = _requete_gateway(
        "POST", "/v1/orders", jeton,
        {"customerRef": "CUS-0000001", "items": [{"productId": PRODUIT_CIRCUIT, "quantity": 1}]},
        {"Idempotency-Key": f"circuit-{int(time.time())}-retour"},
    )
    trace(f"   commande d'essai (circuit semi-ouvert) : HTTP {code} en {duree:.0f} ms — "
          f"{corps.get('orderRef', '')} {corps.get('status', corps.get('detail', ''))}")
    etat = _etat_circuits()
    trace(f"   Circuits après l'essai : {etat}")
    if etat.get("payment") != "closed" or code != 201:
        raise SystemExit("Le circuit ne s'est pas refermé : voir docker compose logs orders-service")

    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "circuit_breaker.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/circuit_breaker.txt")


# ---------------------------------------------------------------------------
# Tests d'intégration des services, sur une base jetable
# ---------------------------------------------------------------------------
# Les tests d'intégration écrivent pour de vrai (commandes, paiements,
# réservations). Sur la base de démo, ces lignes restaient : leur événement
# était déjà parti sur Kafka par l'outbox, et le dashboard comptait des
# commandes de test (ORD-00130022, paiement fabriqué par un double, a fait
# diverger le rapprochement avec PostgreSQL). Ils tournent donc sur une COPIE
# de la base, que le relais de l'outbox ne lit jamais.
BASE_DE_TEST = "market_test"
SERVICES_INTEGRATION = ["orders", "stock", "payment", "catalog", "auth"]


def _preparer_base_de_test() -> None:
    """Recrée `market_test` à l'identique de la base de démo (journaux exclus)."""
    env = load_env()
    admin, source = env["POSTGRES_USER"], env["POSTGRES_DB"]
    roles = ("svc_orders, svc_inventory, svc_payments, svc_auth, svc_catalog, svc_batch, "
             "svc_dashboard, grafana_reader, monitoring")
    say(f"Copie de {source} dans {BASE_DE_TEST} (sans les journaux ops.app_logs)…")
    for sql in (f'DROP DATABASE IF EXISTS {BASE_DE_TEST} WITH (FORCE)',
                f'CREATE DATABASE {BASE_DE_TEST} OWNER "{admin}"'):
        compose("exec", "-T", "postgres", "psql", "-qX", "-v", "ON_ERROR_STOP=1", "-U", admin,
                "-d", "postgres", "-c", sql, capture=True)
    # pg_dump | pg_restore dans le conteneur : rien ne transite par l'hôte, et
    # les propriétaires et droits des objets sont recopiés tels quels.
    compose("exec", "-T", "postgres", "sh", "-c",
            f'pg_dump -U "{admin}" -Fc --exclude-table-data="ops.app_logs*" "{source}" '
            f'| pg_restore -U "{admin}" -d {BASE_DE_TEST} --exit-on-error', capture=True)
    # Ce que pg_dump ne copie pas : les réglages portés par la base elle-même.
    compose("exec", "-T", "postgres", "psql", "-qX", "-v", "ON_ERROR_STOP=1", "-U", admin,
            "-d", "postgres",
            "-c", f"REVOKE CONNECT, TEMPORARY ON DATABASE {BASE_DE_TEST} FROM PUBLIC",
            "-c", f"GRANT CONNECT ON DATABASE {BASE_DE_TEST} TO {roles}",
            "-c", f"ALTER DATABASE {BASE_DE_TEST} SET timezone TO 'Europe/Paris'", capture=True)


def cmd_test_integration(*services: str) -> None:
    """`npm run test:integration` de chaque service, contre `market_test`."""
    choisis = list(services) or SERVICES_INTEGRATION
    inconnus = [s for s in choisis if s not in SERVICES_INTEGRATION]
    if inconnus:
        fail(f"Service inconnu : {', '.join(inconnus)}. Choix : {', '.join(SERVICES_INTEGRATION)}")
    cmd_env()
    _preparer_base_de_test()
    # `npm.cmd` sous Windows : shutil.which trouve le bon exécutable partout.
    npm = shutil.which("npm") or fail("npm introuvable : installez Node.js 22.")
    echecs = []
    try:
        for service in choisis:
            dossier = ROOT / "services" / f"{service}-service"
            if not (dossier / "node_modules").is_dir():
                say(f"Dépendances de {service}-service (npm ci)…")
                subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=dossier, check=True)
            say(f"Tests d'intégration de {service}-service (base {BASE_DE_TEST})…")
            res = subprocess.run([npm, "run", "-s", "test:integration"], cwd=dossier,
                                 env={**os.environ, "POSTGRES_DB": BASE_DE_TEST})
            if res.returncode != 0:
                echecs.append(service)
    finally:
        env = load_env()
        compose("exec", "-T", "postgres", "psql", "-qX", "-U", env["POSTGRES_USER"], "-d", "postgres",
                "-c", f"DROP DATABASE IF EXISTS {BASE_DE_TEST} WITH (FORCE)", check=False, capture=True)
    if echecs:
        fail(f"Tests d'intégration en échec : {', '.join(echecs)}")
    say(f"Tests d'intégration réussis ({', '.join(choisis)}) ; base de démo intacte.")


# ---------------------------------------------------------------------------
# Bulkhead et limitation de débit montrés (volet 3)
# ---------------------------------------------------------------------------
def _en_parallele(nombre: int, appel) -> list:
    """Lance `nombre` appels en même temps ; résultats dans l'ordre de lancement."""
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=nombre) as groupe:
        return list(groupe.map(appel, range(1, nombre + 1)))


def _metrique_orders(nom: str) -> dict[str, float]:
    """Lit un compteur d'orders-service sur son /metrics (route non routée par la gateway)."""
    script = ("fetch('http://localhost:'+(process.env.PORT||3000)+'/metrics')"
              ".then(r=>r.text()).then(t=>console.log(t))")
    res = compose("exec", "-T", "orders-service", "node", "-e", script, check=False, capture=True)
    valeurs: dict[str, float] = {}
    for ligne in res.stdout.splitlines():
        if ligne.startswith(nom + "{"):
            etiquettes, valeur = ligne.rsplit(" ", 1)
            valeurs[etiquettes[len(nom):]] = float(valeur)
    return valeurs


def cmd_bulkhead() -> None:
    """Le bulkhead d'orders-service vers le paiement, rempli puis débordé.

    Le paiement est ralenti (PAYMENT_LATENCY_MS = 2,5 s, sous le timeout de
    3 s : il répond, lentement). 20 commandes partent en 2 s : 10 au plus
    attendent le paiement (BULKHEAD_MAX_CONCURRENT), les suivantes sont refusées
    TOUT DE SUITE (503, Retry-After) au lieu de s'empiler. La saga rend le stock
    des refusées. Le circuit reste fermé : un refus du bulkhead n'est pas une
    panne du paiement.
    """
    cmd_env()
    lignes: list[str] = []

    def trace(texte: str = "") -> None:
        print(texte, flush=True)
        lignes.append(texte)

    jeton = _jeton("admin@market.test")
    _, stock, _ = _requete_gateway("GET", f"/v1/inventory/{PRODUIT_CIRCUIT}", jeton)
    avant = _metrique_orders("dependency_calls_total")
    trace(f"Bulkhead d'orders-service — {dt.datetime.now():%Y-%m-%d %H:%M:%S}")
    trace("Réglage : 10 appels simultanés au plus vers chaque service appelé "
          "(BULKHEAD_MAX_CONCURRENT, services/orders-service/src/clients/httpClient.ts).")
    trace(f"Produit {PRODUIT_CIRCUIT} : {stock.get('available')} disponible(s) avant la rafale.")
    trace()
    trace("1. Paiement ralenti à 2,5 s par appel (PAYMENT_LATENCY_MS=2500)")
    os.environ["PAYMENT_LATENCY_MS"] = "2500"
    compose("up", "-d", "--wait", "--wait-timeout", "120", "payment-service", capture=True)
    try:
        cle = int(time.time())

        def commander(numero: int):
            # 100 ms entre deux départs : les étapes rapides (prix, réservation)
            # ne s'empilent pas, alors que les paiements de 2,5 s s'accumulent
            # jusqu'à la limite. Sans cet écart, c'est l'appel au catalogue qui
            # débordait le premier : le bulkhead aussi, mais pas celui à montrer.
            time.sleep((numero - 1) * 0.1)
            return _requete_gateway(
                "POST", "/v1/orders", jeton,
                {"customerRef": "CUS-0000001", "items": [{"productId": PRODUIT_CIRCUIT, "quantity": 1}]},
                {"Idempotency-Key": f"bulkhead-{cle}-{numero}"},
            )

        trace("2. 20 commandes envoyées par la gateway, une toutes les 100 ms (toutes en 2 s) :")
        resultats = _en_parallele(20, commander)
        for numero, (code, corps, duree) in enumerate(resultats, 1):
            detail = corps.get("status") if code == 201 else corps.get("detail", "")
            trace(f"   commande {numero:2} : HTTP {code} en {duree:5.0f} ms | {detail}")
        payees = sum(1 for code, _, _ in resultats if code == 201)
        refusees = sum(1 for code, corps, _ in resultats
                       if code == 503 and "simultanés vers payment-service" in corps.get("detail", ""))
        trace()
        trace(f"   {payees} payée(s) après ~2,5 s d'attente ; {refusees} refusée(s) par le bulkhead, "
              "sans attendre le paiement")
    finally:
        trace("3. Paiement remis à sa vitesse normale")
        os.environ["PAYMENT_LATENCY_MS"] = "0"
        compose("up", "-d", "--wait", "--wait-timeout", "120", "payment-service", capture=True)

    apres = _metrique_orders("dependency_calls_total")

    def rejets(valeurs: dict[str, float]) -> float:
        return sum(v for k, v in valeurs.items()
                   if 'dependency="payment-service"' in k and 'result="bulkhead_rejected"' in k)

    trace('   Métrique dependency_calls_total{dependency="payment-service",result="bulkhead_rejected"} : '
          f"+{rejets(apres) - rejets(avant):.0f} (visible dans Prometheus et Grafana)")
    trace(f"   Circuits : {_etat_circuits()} (un refus du bulkhead n'ouvre pas le circuit)")
    _, stock_apres, _ = _requete_gateway("GET", f"/v1/inventory/{PRODUIT_CIRCUIT}", jeton)
    trace(f"   Produit {PRODUIT_CIRCUIT} : {stock_apres.get('available')} disponible(s) "
          f"(avant : {stock.get('available')}, {payees} vendu(s)) — stock des refusées rendu par la saga")
    if refusees == 0:
        raise SystemExit("Aucune commande refusée par le bulkhead : la rafale n'a pas été simultanée.")
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "bulkhead.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/bulkhead.txt")


def cmd_debit() -> None:
    """La limitation de débit de la gateway (Traefik) prise en défaut exprès.

    Le middleware `rate-limit` autorise 50 requêtes/s en moyenne avec une
    rafale de 100 (gateway/dynamic/market.yml). 200 requêtes partent presque
    en même temps : environ 100 passent, les autres reçoivent 429, à la
    gateway, sans atteindre le service.
    """
    cmd_env()
    lignes: list[str] = []

    def trace(texte: str = "") -> None:
        print(texte, flush=True)
        lignes.append(texte)

    jeton = _jeton("analyst@market.test")
    trace(f"Limitation de débit de la gateway — {dt.datetime.now():%Y-%m-%d %H:%M:%S}")
    trace("Réglage : middleware rate-limit, 50 req/s en moyenne, rafale de 100 "
          "(gateway/dynamic/market.yml).")
    debut = time.perf_counter()
    resultats = _en_parallele(
        200, lambda _: _requete_gateway("GET", f"/v1/inventory/{PRODUIT_CIRCUIT}", jeton))
    duree = time.perf_counter() - debut
    codes: dict[int, int] = {}
    for code, _, _ in resultats:
        codes[code] = codes.get(code, 0) + 1
    trace(f"200 requêtes GET /v1/inventory/{PRODUIT_CIRCUIT} envoyées en {duree:.1f} s :")
    for code, nombre in sorted(codes.items()):
        sens = {200: "servies", 429: "refusées par la gateway (Too Many Requests)"}.get(code, "")
        trace(f"   HTTP {code} : {nombre:3} {sens}")
    # Une seconde plus tard, le seau s'est rempli à nouveau : le service répond.
    time.sleep(2)
    code, _, _ = _requete_gateway("GET", f"/v1/inventory/{PRODUIT_CIRCUIT}", jeton)
    trace(f"2 s plus tard, la même requête : HTTP {code} (le débit autorisé se reconstitue)")
    if not codes.get(429):
        raise SystemExit("Aucun 429 : la rafale n'a pas dépassé la limite.")
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "rate_limit.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    say("Preuve écrite dans docs/evidence/rate_limit.txt")


# ---------------------------------------------------------------------------
# Test de charge (volet 3)
# ---------------------------------------------------------------------------
def cmd_charge(*args: str) -> None:
    """Pic d'activité joué par Locust, par la gateway, avec de vrais jetons.

    `--utilisateurs N` (20 par défaut) et `--duree 60s`. Les jetons sont posés
    dans l'environnement de `docker compose`, jamais sur la ligne de commande.
    La gateway limite à 50 req/s par adresse : au-delà, les réponses `429` sont
    comptées à part — c'est la limitation de débit, pas une panne.
    """
    utilisateurs, duree = "20", "60s"
    restants = list(args)
    while restants:
        option = restants.pop(0)
        if option == "--utilisateurs" and restants:
            utilisateurs = restants.pop(0)
        elif option == "--duree" and restants:
            duree = restants.pop(0)
        else:
            fail(f"Option inconnue : {option}. Choix : --utilisateurs N, --duree 60s")
    cmd_env()
    os.environ["LOAD_TOKEN_ADMIN"] = _jeton("admin@market.test")
    os.environ["LOAD_TOKEN_ANALYST"] = _jeton("analyst@market.test")
    montee = str(max(1, int(utilisateurs) // 5))
    say(f"Test de charge : {utilisateurs} utilisateurs (montée de {montee}/s) pendant {duree}, "
        "par la gateway…")
    res = compose(
        "--profile", "charge", "run", "--rm", "--no-deps", "load-test",
        "-f", "locustfile.py", "--headless", "--only-summary",
        "-u", utilisateurs, "-r", montee, "-t", duree, "--host", "http://gateway:80",
        check=False, capture=True,
    )
    sortie = (res.stdout + res.stderr).splitlines()
    # Le résumé de Locust commence au premier tableau ; avant, ce sont ses journaux.
    debut = next((i for i, l in enumerate(sortie) if l.lstrip().startswith("Type ")), 0)
    tableau = [l for l in sortie[debut:] if not l.startswith((" Container", "time="))]
    print("\n".join(tableau))

    # Verdict lisible : p95 / p99 de l'ensemble, taux d'échec.
    agrege = [l.split() for l in tableau if l.lstrip().startswith("Aggregated")]
    verdict = ""
    if len(agrege) >= 2:
        requetes, echecs = agrege[0][1], agrege[0][2].split("(")[0]
        centiles = agrege[1]
        verdict = (f"\nVerdict : {requetes} requêtes, {echecs} échec(s) ; "
                   f"p50 {centiles[1]} ms, p95 {centiles[6]} ms, p99 {centiles[8]} ms "
                   "(toutes routes, gateway comprise)")
        print(verdict)
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "load_test.txt").write_text(
        f"Test de charge Locust — {dt.datetime.now():%Y-%m-%d %H:%M:%S}\n"
        f"{utilisateurs} utilisateurs, montée {montee}/s, durée {duree}, par la gateway "
        "(ci/tests/load/locustfile.py)\n\n" + "\n".join(tableau) + "\n" + verdict + "\n",
        encoding="utf-8",
    )
    say("Preuve écrite dans docs/evidence/load_test.txt")
    if res.returncode not in (0, 1):
        fail(f"Locust s'est arrêté avec le code {res.returncode}")


# ---------------------------------------------------------------------------
# Flux temps réel en continu (volet 4)
# ---------------------------------------------------------------------------
# Un conteneur par flux, deux jobs Spark chacun, tenus en écoute par
# data/streaming/spark-jobs/live.py. Les commandes `stream-*` rejouent les MÊMES
# jobs en une passe (preuves, --rejeu) : elles mettent d'abord le flux concerné
# en pause, car deux requêtes sur un même checkpoint se corrompraient.
FLUX_CONTINUS = {
    "stream-orders": "commandes : market.orders.events -> relevé horaire (Vue d'ensemble)",
    "stream-stock": "stock : market.stock.events -> remplissage et alertes (Logistique)",
    "stream-clics": "boutique : market.shop.clicks -> panier abandonné, fraude, suivi",
}


def flux_actif(service: str) -> bool:
    res = subprocess.run(["docker", "ps", "-q", "-f", f"name=^market-{service}$"],
                         text=True, capture_output=True)
    return bool(res.stdout.strip())


def demarrer_flux(*services: str) -> None:
    cibles = list(services or FLUX_CONTINUS)
    say("Démarrage des flux temps réel en continu (Spark Structured Streaming)…")
    compose("--profile", "live", "up", "-d", "--build", *cibles)


def avec_flux_en_pause(service: str, commande, *args) -> None:
    """Exécute une commande `stream-*` en une passe, le flux continu en pause."""
    actif = flux_actif(service)
    if actif:
        say(f"Le flux continu {service} est mis en pause le temps de cette commande "
            "(même checkpoint : deux requêtes ne doivent jamais le partager).")
        compose("--profile", "live", "stop", service)
    try:
        commande(*args)
    finally:
        if actif:
            say(f"Reprise du flux continu {service}.")
            compose("--profile", "live", "start", service)


def _journal_flux(service: str, lignes: int = 200) -> list[str]:
    res = subprocess.run(["docker", "logs", "--tail", str(lignes), f"market-{service}"],
                         text=True, capture_output=True)
    return _sans_bruit(res.stdout + res.stderr)


def cmd_live(option: str = "") -> None:
    """Les trois flux temps réel, en continu.

    Sans option : démarre (ou reconstruit) les trois conteneurs `stream-*`.
    `--etat` : un état par flux et ses dernières lignes de journal.
    `--arret` : arrête les trois flux (les checkpoints restent sur MinIO).
    `--coupure` : la preuve du checkpoint en direct. Le flux des commandes est
    tué net (SIGKILL, aucun arrêt propre), une commande est passée pendant la
    coupure, puis le flux est relancé : il reprend à son checkpoint et la
    commande apparaît UNE fois dans le relevé horaire, rapproché de PostgreSQL.
    """
    cmd_env()
    if option == "":
        start_minio()
        start_kafka()
        demarrer_flux()
        say("Les flux publient en continu ; l'écran se met à jour sans rien relancer.")
        say("État : python market.py live --etat")
    elif option == "--arret":
        compose("--profile", "live", "stop", *FLUX_CONTINUS)
        say("Flux arrêtés. Les checkpoints sont gardés : `python market.py live` reprend "
            "exactement là où ils s'étaient arrêtés.")
    elif option == "--etat":
        for service, role in FLUX_CONTINUS.items():
            etat = "EN MARCHE" if flux_actif(service) else "ARRÊTÉ"
            print(f"\n== {service} [{etat}] — {role}")
            for ligne in _journal_flux(service)[-8:]:
                print(f"   {ligne}")
    elif option == "--coupure":
        _coupure_flux_commandes()
    else:
        fail(f"Option inconnue : {option}. Choix : --etat, --arret, --coupure")


def _coupure_flux_commandes() -> None:
    service = "stream-orders"
    if not flux_actif(service):
        demarrer_flux(service)
        say("Attente du premier passage du flux (60 s)…")
        time.sleep(60)
    say("1/4 Arrêt BRUTAL du flux des commandes (SIGKILL : aucun arrêt propre de Spark).")
    compose("--profile", "live", "kill", "-s", "SIGKILL", service)

    say("2/4 Une commande passée pendant la coupure, par la gateway.")
    env = load_env()
    jeton = _jeton("admin@market.test")
    port = env.get("GATEWAY_PORT", "8080")
    cle = f"coupure-{int(time.time())}"
    requete = urllib.request.Request(
        f"http://localhost:{port}/v1/orders", method="POST",
        data=json.dumps({"customerRef": "CUS-0000001",
                         "items": [{"productId": 1, "quantity": 1}]}).encode(),
        headers={"Authorization": f"Bearer {jeton}", "content-type": "application/json",
                 "Idempotency-Key": cle},
    )
    with urllib.request.urlopen(requete, timeout=30) as reponse:
        commande = json.loads(reponse.read())
    print(f"   {commande.get('orderRef')} : {commande.get('status')} — le flux est arrêté, "
          "l'événement attend dans Kafka.")

    say("3/4 Relance du flux : il repart de son checkpoint.")
    relance = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    compose("--profile", "live", "start", service)
    # On attend le premier micro-lot APRÈS la relance (démarrage des JVM compris,
    # souvent 1 à 2 minutes sur un portable), et le rapprochement qui le suit.
    ref = commande.get("orderRef", "")
    # Sous `trafic`, compter ~7 min sur un portable : 2 à 3 min de démarrage
    # des JVM, pendant lesquelles ~300 commandes s'accumulent, puis le lot de
    # rattrapage (mesuré pendant la répétition de la démo).
    say(f"Attente du rattrapage : {ref} doit entrer dans le registre du flux (10 min au plus)…")
    utiles: list[str] = []
    limite = time.time() + 600
    while time.time() < limite:
        res = subprocess.run(["docker", "logs", "--since", relance, f"market-{service}"],
                             text=True, capture_output=True)
        utiles = [l for l in _sans_bruit(res.stdout + res.stderr)
                  if l.startswith(("Lot ", "Relevé horaire", "Rapprochement", "  heure", "[live"))]
        # Fini quand LA commande passée pendant la coupure est dans le registre
        # dédoublonné du flux (`staging/orders-live`), et qu'un rapprochement avec
        # PostgreSQL a suivi la reprise (les heures révolues : un écart arrête le
        # job). On ne compare pas l'heure en cours : avec `trafic` en même temps,
        # PostgreSQL gagne des commandes entre la lecture de Kafka et la requête
        # JDBC, et l'égalité n'est jamais observée.
        code, parcours = _lire_dashboard(f"order-journey?orderRef={ref}", jeton)
        arrivee = (code == 200 and isinstance(parcours, dict)
                   and parcours["registries"]["created"]["present"])
        if arrivee and any(l.startswith("  heures révolues") for l in utiles):
            utiles.append(f"{ref} : présente dans staging/orders-live "
                          f"(offset Kafka {parcours['registries']['created']['kafkaOffset']}), "
                          f"doublons gardés en raw : {parcours['duplicatesKept']}")
            break
        time.sleep(5)
    else:
        fail(f"{ref} n'est pas entrée dans le registre du flux en 10 minutes : "
             "docker logs market-stream-orders")

    say("4/4 Journal du flux après reprise :")
    for ligne in utiles[-12:]:
        print(f"   {ligne}")
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "checkpoint_coupure.txt").write_text(
        f"Coupure brutale du flux des commandes — {dt.datetime.now():%Y-%m-%d %H:%M:%S}\n\n"
        "1. stream-orders tué (SIGKILL)\n"
        f"2. commande passée pendant la coupure : {commande.get('orderRef')} "
        f"({commande.get('status')})\n"
        "3. stream-orders relancé : reprise au checkpoint\n"
        "4. journal après reprise (le rapprochement PostgreSQL heure par heure\n"
        "   prouve qu'aucune commande n'est perdue ni comptée deux fois) :\n\n"
        + "\n".join(utiles[-12:]) + "\n",
        encoding="utf-8",
    )
    say("Preuve écrite dans docs/evidence/checkpoint_coupure.txt")

def cmd_trafic(*args: str) -> None:
    """Activité de boutique EN DIRECT : de vraies commandes, passées par la gateway.

    Pensée pour la démo : pendant qu'elle tourne, les chiffres du jour, le
    graphique horaire et les alertes de stock bougent à l'écran sans qu'on y
    touche. Rien n'est inventé côté données : chaque commande suit la saga
    complète (prix au Catalogue, réservation au Stock, paiement), passe par
    l'outbox puis Kafka, et Spark la compte — le rapprochement avec PostgreSQL
    reste donc juste. Une part des commandes dépasse 200 € : le paiement est
    refusé et le stock réservé est rendu (compensation de la saga).

        python market.py trafic                      # jusqu'à Ctrl+C
        python market.py trafic --rythme 2 --duree 5m --refus 20
    """
    import random

    reglages = {"--rythme": "3", "--duree": "", "--refus": "15"}
    i = 0
    while i < len(args):
        if args[i] in reglages and i + 1 < len(args):
            reglages[args[i]] = args[i + 1]
            i += 2
        else:
            fail(f"Argument inconnu : {args[i]}. Usage : trafic [--rythme s] [--duree 5m] [--refus %]")
    try:
        rythme = float(reglages["--rythme"])
        part_refus = int(reglages["--refus"]) / 100
        duree = reglages["--duree"]
        fin = (time.monotonic() + int(duree[:-1]) * (60 if duree.endswith("m") else 1)
               if duree else None)
    except ValueError:
        fail("--rythme en secondes, --duree en s ou m (ex. 90s, 5m), --refus en pourcentage.")
    if rythme < 0.5 or not 0 <= part_refus <= 1:
        fail("--rythme doit valoir au moins 0.5 s et --refus être entre 0 et 100.")

    cmd_env()
    env = load_env()
    base = f"http://localhost:{env.get('GATEWAY_PORT', '8080')}"
    hasard = random.Random()
    etat = {"jeton": _jeton(), "obtenu": time.monotonic()}

    def appel(chemin: str, corps: dict, entetes: dict | None = None) -> tuple[int, dict]:
        # Le jeton vit 15 min : on le renouvelle avant qu'il expire.
        if time.monotonic() - etat["obtenu"] > 600:
            etat["jeton"], etat["obtenu"] = _jeton(), time.monotonic()
        req = urllib.request.Request(
            base + chemin, data=json.dumps(corps).encode(),
            headers={"content-type": "application/json",
                     "authorization": f"Bearer {etat['jeton']}", **(entetes or {})})
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return res.status, json.load(res)
        except urllib.error.HTTPError as err:
            brut = err.read().decode()
            try:
                return err.code, json.loads(brut)
            except json.JSONDecodeError:
                return err.code, {"detail": brut[:200]}
        except (urllib.error.URLError, TimeoutError) as err:
            return 0, {"detail": str(err)}

    statut, reponse = appel("/graphql", {"query": "{ searchProducts(status: active, limit: 100) "
                                               "{ items { productId priceCents } } }"})
    produits = ((reponse.get("data") or {}).get("searchProducts") or {}).get("items", [])
    if statut != 200 or not produits:
        fail(f"Catalogue injoignable ({statut}) : {str(reponse)[:200]}")
    abordables = [p for p in produits if p["priceCents"] <= 8_000] or produits
    chers = [p for p in produits if p["priceCents"] >= 10_000] or produits
    canaux = ["WEB"] * 6 + ["MOBILE_APP"] * 3 + ["MARKETPLACE"]

    say(f"Trafic en direct : une commande toutes les ~{rythme:g} s, {part_refus:.0%} au-dessus "
        f"de 200 € (refusées). {'Durée : ' + duree if duree else 'Ctrl+C pour arrêter.'}")
    compte = {"PAID": 0, "PAYMENT_FAILED": 0, "autre": 0}
    montant_paye = 0
    try:
        n = 0
        while fin is None or time.monotonic() < fin:
            n += 1
            if hasard.random() < part_refus:
                produit = hasard.choice(chers)
                quantite = 20_001 // produit["priceCents"] + 1  # juste au-dessus de 200 €
                items = [{"productId": produit["productId"], "quantity": quantite}]
            else:
                # Panier « normal » : plafonné à 180 €, pour rester sous la limite
                # du paiement (seule la part --refus doit être refusée).
                items, total_panier = [], 0
                for p in hasard.sample(abordables, k=hasard.choice([1, 1, 2, 3])):
                    quantite = hasard.choice([1, 1, 1, 2])
                    if total_panier + p["priceCents"] * quantite > 18_000:
                        continue
                    items.append({"productId": p["productId"], "quantity": quantite})
                    total_panier += p["priceCents"] * quantite
                if not items:
                    moins_cher = min(abordables, key=lambda p: p["priceCents"])
                    items = [{"productId": moins_cher["productId"], "quantity": 1}]
            statut, corps = appel(
                "/v1/orders",
                {"customerRef": f"CUS-{hasard.randint(1, 20_000):07d}",
                 "channel": hasard.choice(canaux), "items": items},
                {"idempotency-key": f"trafic-{int(time.time() * 1000)}-{n}"})
            etat_commande = corps.get("status", "?")
            total = corps.get("totalCents") or 0
            if etat_commande == "PAID":
                compte["PAID"] += 1
                montant_paye += total
            elif etat_commande == "PAYMENT_FAILED":
                compte["PAYMENT_FAILED"] += 1
            else:
                compte["autre"] += 1
            detail = corps.get("failureReason") or ("" if statut in (200, 201) else corps.get("detail", ""))
            print(f"  {dt.datetime.now():%H:%M:%S}  {corps.get('orderRef', '—'):<13} "
                  f"{total / 100:>8.2f} €  {etat_commande:<15} {str(detail)[:60]}", flush=True)
            time.sleep(max(0.2, hasard.uniform(0.5, 1.5) * rythme))
    except KeyboardInterrupt:
        print()
    say(f"Bilan : {compte['PAID']} payée(s) ({montant_paye / 100:.2f} €), "
        f"{compte['PAYMENT_FAILED']} refusée(s) et stock rendu, {compte['autre']} autre(s). "
        "Les écrans se mettent à jour au prochain relevé (≈ 15 s à 1 min).")


# ------------------------------------------------------------ Préparation démo
# Conteneurs attendus pendant une démonstration. `kafka-exporter` n'a pas de
# healthcheck : il compte s'il TOURNE.
# Messages en attente au-delà desquels un flux est considéré comme décroché.
RETARD_TOLERE = 100

CONTENEURS_DEMO = [
    "postgres", "mongodb", "kafka", "minio", "auth-service", "stock-service",
    "payment-service", "orders-service", "catalog-service", "dashboard-api", "gateway",
    "shop", "prometheus", "grafana", "tempo", "otel-collector", "kafka-exporter",
]


def _age_minutes(iso: str | None) -> float | None:
    if not iso:
        return None
    instant = dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return (dt.datetime.now(dt.timezone.utc) - instant).total_seconds() / 60


def _lire_dashboard(chemin: str, jeton: str) -> tuple[int, dict | list | None]:
    env = load_env()
    url = f"http://127.0.0.1:{env.get('GATEWAY_PORT', '8080')}/api/v1/dashboard/{chemin}"
    req = urllib.request.Request(url, headers={"authorization": f"Bearer {jeton}"})
    try:
        with urllib.request.urlopen(req, timeout=10) as res:
            return res.status, json.load(res)
    except urllib.error.HTTPError as err:
        return err.code, None
    except (urllib.error.URLError, TimeoutError):
        return 0, None


def _verifications_demo() -> list[tuple[str, bool, str, str | None]]:
    """Chaque vérification : (quoi, ok, détail, remède proposé si rouge)."""
    resultats: list[tuple[str, bool, str, str | None]] = []

    def noter(quoi: str, ok: bool, detail: str, remede: str | None = None) -> None:
        resultats.append((quoi, ok, detail, None if ok else remede))
        print(f"  {'✔' if ok else '✖'} {quoi:<34} {detail}", flush=True)

    # 1. Conteneurs
    res = compose("ps", "--format", "{{.Service}}|{{.State}}|{{.Health}}", check=False, capture=True)
    etats = {}
    for ligne in res.stdout.strip().splitlines():
        service, etat, sante = (ligne.split("|") + ["", ""])[:3]
        etats[service] = (etat, sante)
    malades = [s for s in CONTENEURS_DEMO
               if etats.get(s, ("absent", ""))[0] != "running"
               or etats.get(s, ("", ""))[1] not in ("", "healthy")]
    noter("Conteneurs", not malades,
          f"{len(CONTENEURS_DEMO) - len(malades)}/{len(CONTENEURS_DEMO)} en bonne santé"
          + (f" — à revoir : {', '.join(malades)}" if malades else ""),
          "python market.py up")

    # 2. Flux temps réel
    arretes = [s for s in FLUX_CONTINUS if not flux_actif(s)]
    noter("Flux temps réel (Spark)", not arretes,
          "3/3 en marche" if not arretes else f"arrêté(s) : {', '.join(arretes)}",
          "python market.py live")

    # 3. Connexion des quatre rôles
    jetons: dict[str, str] = {}
    for compte, role in COMPTES_DEMO.items():
        try:
            with contextlib.redirect_stderr(io.StringIO()):
                jetons[role] = _jeton(compte)
        except SystemExit:
            pass
    noter("Connexion des 4 rôles", len(jetons) == 4,
          f"{len(jetons)}/4 jetons obtenus par la gateway",
          "python market.py status, puis docker compose logs auth-service")
    admin = jetons.get("admin")
    if not admin:
        return resultats

    # 4. Relevés servis à l'écran, et leur fraîcheur
    code, resume = _lire_dashboard("summary", admin)
    if code == 200 and isinstance(resume, dict):
        source = resume["sources"]["orders"]["kind"]
        age = _age_minutes(resume["generatedAt"]) or 0
        aujourdhui = resume["day"] == dt.date.today().isoformat()
        noter("Chiffres du jour", source == "stream" and age < 5 and aujourdhui,
              f"source {source}, publiés il y a {age:.0f} min, journée {resume['day']}",
              "python market.py live --etat (le flux des commandes doit tourner)")
        rapprochement = resume.get("reconciliation") or {}
        jour = rapprochement.get("currentDay") or {}
        noter("Rapprochement avec PostgreSQL",
              bool(rapprochement) and rapprochement.get("closedDaysMatch") is True
              and jour.get("matches") is not False,
              f"{rapprochement.get('daysChecked', 0)} jour(s) vérifié(s), "
              f"aujourd'hui {jour.get('orders', '?')} = {jour.get('postgresOrders', '?')} en base"
              if rapprochement else "aucun rapprochement publié",
              "python market.py reset (une commande a été écrite hors du parcours normal)")
    else:
        noter("Chiffres du jour", False, f"HTTP {code}", "python market.py lake-run")

    for chemin, quoi, limite, remede in (
        ("overview/orders", "Commandes par heure", 5, "python market.py live"),
        ("alerts", "Alertes de stock", 5, "python market.py live"),
        ("shop-activity", "Paniers abandonnés et fraude", 30, "python market.py live"),
        ("sales-history", "Historique 30 jours (batch)", 24 * 60, "python market.py lake-run"),
    ):
        code, releve = _lire_dashboard(chemin, admin)
        if code == 200 and isinstance(releve, dict):
            age = _age_minutes(releve.get("generatedAt")) or 0
            noter(quoi, age < limite, f"publié il y a {age:.0f} min (limite {limite} min)", remede)
        else:
            noter(quoi, False, f"HTTP {code} — relevé non publié", remede)

    # Le retard est mesuré quand le job publie son relevé : les messages arrivés
    # PENDANT le micro-lot y figurent toujours. Exiger 0 ferait passer ce point
    # au rouge au hasard (et toujours pendant `trafic`) ; un flux décroché, lui,
    # accumule des centaines de messages.
    code, flux = _lire_dashboard("stream", admin)
    pire = max((f.get("lagMessages", 0) for f in flux), default=0) if isinstance(flux, list) else None
    noter("Retard des flux Kafka", code == 200 and pire is not None and pire <= RETARD_TOLERE,
          f"au plus {pire} message(s) en attente par flux (tolérance {RETARD_TOLERE} : un micro-lot)"
          if isinstance(flux, list) else f"HTTP {code}",
          "attendre une minute, puis python market.py live --etat")

    # 5. Ce que la démo écrit : outbox vidées
    try:
        attente = _outbox_en_attente("orders.outbox") + _outbox_en_attente("inventory.outbox")
        noter("Outbox publiées dans Kafka", attente == 0, f"{attente} événement(s) en attente",
              "docker compose logs orders-service stock-service (Kafka joignable ?)")
    except Exception as err:  # noqa: BLE001 — une vérification ne doit pas tout arrêter
        noter("Outbox publiées dans Kafka", False, str(err)[:80], "python market.py status")

    # 6. Observabilité
    try:
        cibles = _prometheus("targets")["data"]["activeTargets"]
        bas = [c["labels"].get("job", "?") + "/" + c["labels"].get("instance", "?")
               for c in cibles if c["health"] != "up"]
        noter("Cibles Prometheus", not bas, f"{len(cibles) - len(bas)}/{len(cibles)} collectées"
              + (f" — en panne : {', '.join(bas[:3])}" if bas else ""), "python market.py observability")
        alertes = [a["labels"]["alertname"] for a in _prometheus("alerts")["data"]["alerts"]
                   if a["state"] == "firing"]
        noter("Alertes Prometheus", not alertes,
              "aucune en cours" if not alertes else f"en cours : {', '.join(sorted(set(alertes)))}",
              "http://localhost:9090/alerts")
    except Exception as err:  # noqa: BLE001
        noter("Cibles Prometheus", False, str(err)[:80], "docker compose up -d prometheus")

    env = load_env()
    for quoi, url in (("Boutique", f"http://127.0.0.1:{env.get('SHOP_PORT', '3000')}/"),
                      ("Grafana", f"http://127.0.0.1:{env.get('GRAFANA_PORT', '3010')}/api/health")):
        try:
            with urllib.request.urlopen(url, timeout=10) as res:
                noter(quoi, res.status == 200, f"HTTP {res.status}", "python market.py up")
        except (urllib.error.URLError, TimeoutError) as err:
            noter(quoi, False, str(err)[:60], "python market.py up")
    return resultats


def _repetition_demo() -> None:
    """Joue le script de docs/soutenance/demo-10min.md de bout en bout, chronométré.

    Écran : les étapes de ci/tests/ui/repetition.spec.ts (un vrai Chrome).
    Terminal : les vraies commandes de la démo, au même moment que dans le
    script — `trafic` tourne pendant la Vue d'ensemble, `circuit` pendant que
    l'onglet Observabilité attend le badge « OUVERT ».
    La durée de chaque étape est comparée à celle prévue par le script.
    """
    dossier = ROOT / "ci" / "tests" / "ui"
    if not (dossier / "node_modules").exists():
        subprocess.run(["npm", "install"], cwd=dossier, check=True)
    journaux = EVIDENCE / "repetition"
    journaux.mkdir(parents=True, exist_ok=True)
    lignes: list[tuple[str, str, float, int, bool, str]] = []

    def ecran(numero: int, minute: str, quoi: str, prevu: int) -> None:
        say(f"[{minute}] écran — {quoi}")
        debut = time.time()
        res = subprocess.run(["npx", "playwright", "test", "repetition.spec.ts", "-g", f"étape {numero} "],
                             cwd=dossier, text=True, capture_output=True)
        (journaux / f"ecran-{numero}.txt").write_text(res.stdout + res.stderr, encoding="utf-8")
        ok = res.returncode == 0
        erreur = next((l.strip() for l in res.stdout.splitlines() if "Error:" in l), "")
        lignes.append((minute, f"écran : {quoi}", time.time() - debut, prevu, ok,
                       "capture ci/tests/ui/captures/demo-*.png" if ok else erreur[:90]))

    def terminal(minute: str, quoi: str, prevu: int, *commande: str) -> None:
        say(f"[{minute}] terminal — python market.py {' '.join(commande)}")
        debut = time.time()
        res = subprocess.run([sys.executable, str(ROOT / "market.py"), *commande],
                             cwd=ROOT, text=True, capture_output=True)
        nom = "-".join(c.strip("-") for c in commande)
        (journaux / f"terminal-{nom}.txt").write_text(res.stdout + res.stderr, encoding="utf-8")
        lignes.append((minute, f"terminal : {quoi}", time.time() - debut, prevu, res.returncode == 0,
                       "" if res.returncode == 0 else (res.stderr.strip().splitlines() or ["?"])[-1][:90]))

    debut_total = time.time()
    ecran(1, "1:00", "un client commande deux produits", 90)
    ecran(2, "2:30", "commande > 200 € refusée, stock rendu", 45)

    say("[3:15] terminal T1 — python market.py trafic --rythme 1 (en arrière-plan)")
    sortie_trafic = (journaux / "terminal-trafic.txt").open("w", encoding="utf-8")
    trafic = subprocess.Popen([sys.executable, "-u", str(ROOT / "market.py"), "trafic", "--rythme", "1"],
                              cwd=ROOT, text=True, stdout=sortie_trafic, stderr=subprocess.STDOUT)
    try:
        ecran(3, "3:30", "chiffres du jour qui montent, historique 30 jours", 90)

        # La reprise au checkpoint dure plusieurs minutes sous trafic : lancée
        # dans son propre terminal (T3) et suivie dans une 3e fenêtre, pendant que
        # la démo continue. On n'en lit le résultat qu'à la fin.
        say("[5:00] terminal T3 — python market.py live --coupure (en arrière-plan), 3e fenêtre ouverte")
        debut_coupure = time.time()
        journal_coupure = journaux / "terminal-live-coupure.txt"
        sortie_coupure = journal_coupure.open("w", encoding="utf-8")
        coupure = subprocess.Popen([sys.executable, "-u", str(ROOT / "market.py"), "live", "--coupure"],
                                   cwd=ROOT, text=True, stdout=sortie_coupure, stderr=subprocess.STDOUT)
        sortie_suivi = (journaux / "ecran-7.txt").open("w", encoding="utf-8")
        # Dossier de résultats à part : Playwright vide le sien à chaque lancement.
        suivi = subprocess.Popen(["npx", "playwright", "test", "repetition.spec.ts", "-g", "étape 7 ",
                                  "--output", "resultats-coupure"],
                                 cwd=dossier, text=True, stdout=sortie_suivi, stderr=subprocess.STDOUT,
                                 env={**os.environ, "JOURNAL_COUPURE": str(journal_coupure)})
        ecran(4, "5:45", "réassort +50 depuis une alerte", 60)

        say("[6:45] terminal T2 — python market.py circuit (en arrière-plan), écran Observabilité")
        debut_circuit = time.time()
        sortie_circuit = (journaux / "terminal-circuit.txt").open("w", encoding="utf-8")
        circuit = subprocess.Popen([sys.executable, "-u", str(ROOT / "market.py"), "circuit"],
                                   cwd=ROOT, text=True, stdout=sortie_circuit, stderr=subprocess.STDOUT)
        ecran(5, "6:45", "badge « circuit payment-service : OUVERT »", 75)
        code_circuit = circuit.wait(timeout=600)
        sortie_circuit.close()
        lignes.append(("6:45", "terminal : circuit ouvert puis refermé", time.time() - debut_circuit, 75,
                       code_circuit == 0, "" if code_circuit == 0 else "voir terminal-circuit.txt"))
        ecran(6, "8:00", "analyste : 403 du Stock et de l'onglet", 45)

        # 260 s : de 5:00, où le flux est tué, à 9:20, où l'on montre la commande.
        say("[9:20] la commande passée pendant la coupure : attente du résultat")
        code_suivi = suivi.wait(timeout=800)
        lignes.append(("9:20", "écran : commande de la coupure comptée, 0 doublon",
                       time.time() - debut_coupure, 260, code_suivi == 0,
                       "" if code_suivi == 0 else "voir ecran-7.txt"))
        code_coupure = coupure.wait(timeout=800)
        lignes.append(("9:20", "terminal : arrêt brutal du flux et reprise au checkpoint",
                       time.time() - debut_coupure, 260, code_coupure == 0,
                       "" if code_coupure == 0 else "voir terminal-live-coupure.txt"))
        sortie_coupure.close()
        sortie_suivi.close()
    finally:
        trafic.send_signal(signal.SIGINT)
        try:
            trafic.wait(timeout=30)
        except subprocess.TimeoutExpired:
            trafic.kill()
        sortie_trafic.close()
    bilan = [l for l in (journaux / "terminal-trafic.txt").read_text(encoding="utf-8").splitlines() if "Bilan" in l]
    terminal("8:45", "time-travel Delta (à lancer AVANT la soutenance)", 40, "time-travel")

    duree = time.time() - debut_total
    rapport = [f"Répétition automatique de la démo — {dt.datetime.now():%Y-%m-%d %H:%M}",
               "Script : docs/soutenance/demo-10min.md · journaux : docs/evidence/repetition/", "",
               f"{'min':<5} {'étape':<62} {'durée':>6} {'prévu':>6}  état"]
    for minute, quoi, secondes, prevu, ok, detail in lignes:
        depasse = " (déborde)" if ok and secondes > prevu * 1.5 else ""
        rapport.append(f"{minute:<5} {quoi:<62} {secondes:>5.0f}s {prevu:>5}s  "
                       f"{'OK' if ok else 'ÉCHEC'}{depasse}{'  ' + detail if not ok and detail else ''}")
    rapport += ["", f"Durée totale : {duree / 60:.1f} min (la démo réelle en compte 10, avec la parole ;",
                "les durées « écran » incluent ~5 s de démarrage du navigateur et de connexion).",
                *(["trafic — " + b.replace("\x1b[1;34m▶\x1b[0m ", "").strip() for b in bilan])]
    (EVIDENCE / "repetition_demo.txt").write_text("\n".join(rapport) + "\n", encoding="utf-8")
    print("\n" + "\n".join(rapport))
    echecs = [l for l in lignes if not l[4]]
    if echecs:
        fail(f"{len(echecs)} étape(s) en échec : à reprendre avant la soutenance "
             "(détail dans docs/evidence/repetition/).")
    say("Répétition réussie → docs/evidence/repetition_demo.txt "
        "(captures : ci/tests/ui/captures/demo-*.png). `python market.py reset` avant la vraie démo.")


def cmd_demo(*args: str) -> None:
    """Vérifie, avant d'entrer en salle, tout ce qui peut faire rater la démo.

    `--pret` (défaut) : conteneurs, flux Spark, connexion des 4 rôles, fraîcheur
    de chaque relevé affiché, rapprochement avec PostgreSQL, outbox vidées,
    Prometheus et Grafana. Chaque ligne rouge vient avec sa commande de secours.
    `--reparer` : applique en plus les remèdes sûrs (flux arrêtés relancés,
    batch rejoué si un relevé batch manque), puis revérifie.
    `--repetition` : joue le script de 10 minutes de bout en bout, écran et
    terminal, et chronomètre chaque étape (modifie la base, comme la démo).
    Rien n'est effacé : `reset` reste une décision humaine.
    """
    if "--repetition" in args:
        _repetition_demo()
        return
    reparer = "--reparer" in args
    say("Vérification avant démo…")
    resultats = _verifications_demo()
    rouges = [r for r in resultats if not r[1]]
    if rouges and reparer:
        remedes = {r[3] for r in rouges}
        if "python market.py live" in remedes or any(r[0] == "Flux temps réel (Spark)" for r in rouges):
            demarrer_flux()
        if "python market.py lake-run" in remedes:
            cmd_lake_run()
        say("Remèdes appliqués ; nouvelle vérification (les flux publient en ~1 min)…")
        time.sleep(60)
        resultats = _verifications_demo()
        rouges = [r for r in resultats if not r[1]]

    env = load_env()
    lignes = [f"Vérification avant démo — {dt.datetime.now():%Y-%m-%d %H:%M}", ""]
    lignes += [f"{'OK ' if ok else 'KO '} {quoi:<34} {detail}" for quoi, ok, detail, _ in resultats]
    if rouges:
        lignes += ["", "À faire avant d'entrer :"]
        lignes += [f"  - {quoi} : {remede}" for quoi, _, _, remede in rouges if remede]
    lignes += [
        "", "À ouvrir, dans cet ordre (docs/soutenance/demo-10min.md) :",
        f"  1. Boutique, déconnectée     http://localhost:{env.get('SHOP_PORT', '3000')}",
        f"  2. Boutique, fenêtre privée  http://localhost:{env.get('SHOP_PORT', '3000')}/dashboard (admin)",
        "  3. Terminal T1 : python market.py trafic --rythme 1   (à lancer à 3:15)",
        "  4. Terminal T3 : live --coupure (à 5:00), suivi dans une 3e fenêtre, onglet Commandes",
        "  5. Terminal T2 : circuit, puis la sortie de time-travel (lancé avant)",
        f"  Secours : Grafana http://localhost:{env.get('GRAFANA_PORT', '3010')}, preuves dans docs/evidence/",
    ]
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "demo_pret.txt").write_text("\n".join(lignes) + "\n", encoding="utf-8")
    print("\n".join(lignes[len(resultats) + 2:]))
    if rouges:
        fail(f"{len(rouges)} point(s) à corriger avant la démo (détail ci-dessus, "
             "ou python market.py demo --reparer).")
    say(f"Tout est vert : {len(resultats)} vérifications. → docs/evidence/demo_pret.txt")


COMMANDS = {
    "up": cmd_up, "down": cmd_down, "reset": cmd_reset, "status": cmd_status,
    "secrets": cmd_secrets, "env": cmd_env, "verify": cmd_verify, "explain": cmd_explain,
    "jwt-keys": cmd_jwt_keys, "mongosh": cmd_mongosh, "verify-catalog": cmd_verify_catalog,
    "backup": cmd_backup, "restore-test": cmd_restore_test, "purge-logs": cmd_purge_logs,
    "tools": cmd_tools, "minio": cmd_minio, "lake-run": cmd_lake_run,
    "catalog": cmd_catalog, "time-travel": cmd_time_travel,
    "kafka": cmd_kafka, "outbox-demo": cmd_outbox_demo, "rbac-demo": cmd_rbac_demo,
    "stream-stock": cmd_stream_stock, "stream-orders": cmd_stream_orders,
    "clics": cmd_clics, "stream-clics": cmd_stream_clics, "fraude": cmd_fraude,
    "observability": cmd_observability, "e2e": cmd_e2e, "ui": cmd_ui,
}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] in {"-h", "--help", "help"}:
        print(__doc__)
        sys.exit(0)
    name, rest = sys.argv[1], sys.argv[2:]
    if name == "seed":
        cmd_seed(force="--force" in rest)
    elif name == "token":
        cmd_token(rest[0] if rest else "admin@market.test")
    elif name == "psql":
        cmd_psql(rest[0] if rest else "admin")
    elif name == "events":
        cmd_events(*rest[:2])
    elif name == "stream-stock":
        avec_flux_en_pause("stream-stock", cmd_stream_stock, *rest[:1])
    elif name == "stream-orders":
        avec_flux_en_pause("stream-orders", cmd_stream_orders, *rest[:1])
    elif name == "live":
        cmd_live(*rest[:1])
    elif name == "circuit":
        cmd_circuit()
    elif name == "charge":
        cmd_charge(*rest)
    elif name == "bulkhead":
        cmd_bulkhead()
    elif name == "debit":
        cmd_debit()
    elif name == "test-integration":
        cmd_test_integration(*rest)
    elif name == "clics":
        cmd_clics(*rest)
    elif name == "stream-clics":
        avec_flux_en_pause("stream-clics", cmd_stream_clics, *rest[:1])
    elif name == "fraude":
        cmd_fraude(*rest[:1])
    elif name == "trafic":
        cmd_trafic(*rest)
    elif name == "demo":
        cmd_demo(*rest)
    elif name == "observability":
        cmd_observability(*rest[:1])
    elif name == "e2e":
        cmd_e2e(*rest)
    elif name == "ui":
        cmd_ui(*rest)
    elif name in COMMANDS:
        COMMANDS[name]()
    else:
        fail(f"Commande inconnue : {name}. `python market.py help` pour la liste.")
