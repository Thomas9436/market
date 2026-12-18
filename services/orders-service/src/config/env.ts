import { z } from "zod";

// z.coerce.boolean() ferait Boolean("false") === true : AUTH_DISABLED=false
// désactiverait l'authentification.
const envBoolean = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return defaultValue;
      const normalized = v.trim().toLowerCase();
      if (["true", "1", "yes", "oui", "on"].includes(normalized)) return true;
      if (["false", "0", "no", "non", "off"].includes(normalized)) return false;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `valeur booléenne attendue (true/false), reçu « ${v} »`,
      });
      return defaultValue;
    });

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SERVICE_NAME: z.string().default("orders-service"),
  SERVICE_VERSION: z.string().default("1.0.0"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("0.0.0.0"),
  OPENAPI_CONTRACT: z.string().default("/app/contracts/openapi/orders.v1.yaml"),
  EXPOSE_DOCS: envBoolean(true),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),

  POSTGRES_HOST: z.string().default("postgres"),
  POSTGRES_PORT: z.coerce.number().int().default(5432),
  POSTGRES_DB: z.string().default("market"),
  PG_SVC_ORDERS_USER: z.string().default("svc_orders"),
  PG_SVC_ORDERS_PASSWORD: z.string().min(1, "mot de passe du rôle svc_orders manquant"),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(20).default(8),
  PG_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),

  JWKS_URL: z.string().url().optional(),
  JWT_PUBLIC_KEY: z.string().optional(),
  JWT_PUBLIC_KEY_PATH: z.string().optional(),
  JWT_ISSUER: z.string().default("market-auth"),
  JWT_AUDIENCE: z.string().default("market"),
  AUTH_DISABLED: envBoolean(false),

  // --- services appelés par la saga ---
  AUTH_SERVICE_URL: z.string().url().default("http://auth-service:3000"),
  STOCK_SERVICE_URL: z.string().url().default("http://stock-service:3000"),
  PAYMENT_SERVICE_URL: z.string().url().default("http://payment-service:3000"),
  // Le compte technique avec lequel ce service appelle les autres.
  SVC_CLIENT_ID: z.string().default("svc-orders"),
  SVC_CLIENT_SECRET: z.string().optional(),

  // `stub` lit data/seed/catalog_products.json ; `graphql` interrogera
  // catalog-service quand il existera.
  CATALOG_MODE: z.enum(["stub", "graphql"]).default("stub"),
  CATALOG_SEED_FILE: z.string().default("/app/data/seed/catalog_products.json"),
  CATALOG_SERVICE_URL: z.string().url().default("http://catalog-service:3000"),

  // --- résilience des appels sortants ---
  HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(3_000),
  // Connexion (résolution DNS comprise). Sans borne, appeler un conteneur
  // arrêté attendait 5 s par tentative (EAI_AGAIN du DNS de Docker).
  HTTP_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(1_000),
  HTTP_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  HTTP_RETRY_BASE_MS: z.coerce.number().int().positive().default(100),
  // Nombre d'appels simultanés autorisés par service appelé : au-delà, on
  // refuse vite au lieu de laisser les requêtes s'empiler (bulkhead).
  BULKHEAD_MAX_CONCURRENT: z.coerce.number().int().min(1).max(100).default(10),
  // Circuit breaker : % d'échecs qui l'ouvre, et temps avant un essai prudent.
  CIRCUIT_ERROR_THRESHOLD_PCT: z.coerce.number().int().min(1).max(100).default(50),
  CIRCUIT_RESET_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  CIRCUIT_VOLUME_THRESHOLD: z.coerce.number().int().min(1).max(100).default(3),
  // Fenêtre où les échecs sont comptés. Deux contraintes opposées :
  // - elle doit contenir CIRCUIT_VOLUME_THRESHOLD appels échoués, même lents
  //   (jusqu'à ~9,5 s chacun : 3 tentatives de 3 s) — avec les 10 s par défaut
  //   d'opossum, le circuit ne s'ouvrait jamais (trouvé par `market.py circuit`) ;
  // - elle doit oublier vite les succès d'AVANT la panne : avec 60 s et du
  //   trafic (1 commande/s), une panne totale n'ouvrait le circuit qu'au bout
  //   de ~45 s — trouvé par la répétition de la démo (`trafic` + `circuit`).
  // 25 s satisfait les deux ; le test unitaire vérifie la règle, pas la valeur.
  CIRCUIT_ROLLING_WINDOW_MS: z.coerce.number().int().positive().default(25_000),

  // --- Kafka et relais de l'outbox (volet 4) ---
  // Désactivé par défaut : les tests d'intégration et la CI contrats n'ont pas
  // de broker. docker-compose.yml le passe à true.
  KAFKA_ENABLED: envBoolean(false),
  KAFKA_BROKERS: z.string().default("kafka:9092"),
  KAFKA_CLIENT_ID: z.string().default("orders-service"),
  KAFKA_TOPIC_ORDERS: z.string().default("market.orders.events"),
  KAFKA_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(3_000),
  KAFKA_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  // Fréquence de relecture de l'outbox et taille d'un lot. Un lot plus grand
  // réduit le nombre d'allers-retours ; un intervalle plus court réduit le
  // délai d'affichage dans le dashboard.
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(100).default(1_000),
  OUTBOX_RELAY_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(100),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  OTEL_ENABLED: envBoolean(false),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "(racine)"} : ${i.message}`)
      .join("\n");
    throw new Error(`Configuration invalide (variables d'environnement) :\n${details}`);
  }
  const env = parsed.data;

  if (env.AUTH_DISABLED && env.NODE_ENV === "production") {
    throw new Error("AUTH_DISABLED=true est interdit avec NODE_ENV=production.");
  }
  if (!env.AUTH_DISABLED && !env.JWKS_URL && !env.JWT_PUBLIC_KEY && !env.JWT_PUBLIC_KEY_PATH) {
    throw new Error(
      "Aucun moyen de vérifier les jetons : définissez JWKS_URL, JWT_PUBLIC_KEY ou JWT_PUBLIC_KEY_PATH.",
    );
  }
  // Sans secret technique, la saga ne peut appeler personne : autant le dire au
  // démarrage plutôt qu'à la première commande.
  if (env.NODE_ENV === "production" && !env.SVC_CLIENT_SECRET) {
    throw new Error("SVC_CLIENT_SECRET est obligatoire : la saga en a besoin pour appeler les autres services.");
  }
  return env;
}

export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

export function resetEnvCache(): void {
  cached = undefined;
}
