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

// Docker Compose transmet souvent une variable non définie comme chaîne vide :
// sans ce nettoyage, JWKS_URL="" ferait échouer la validation d'URL.
const optionalUrl = () =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().url().optional());

const optionalText = () =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().optional());

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SERVICE_NAME: z.string().default("catalog-service"),
  SERVICE_VERSION: z.string().default("1.0.0"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("0.0.0.0"),
  // Contrat GraphQL : source unique du schéma ET des droits (@requireRoles).
  GRAPHQL_SCHEMA: z.string().default("/app/contracts/graphql/catalog.graphql"),
  GRAPHQL_PATH: z.string().default("/graphql"),
  // Apollo Sandbox / introspection : jamais en production.
  EXPOSE_DOCS: envBoolean(true),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  GRAPHQL_MAX_DEPTH: z.coerce.number().int().min(1).max(20).default(8),

  // MongoDB : base du catalogue (données métier du service).
  MONGO_HOST: z.string().default("mongodb"),
  MONGO_PORT: z.coerce.number().int().default(27017),
  MONGO_DB: z.string().default("catalog"),
  MONGO_COLLECTION: z.string().default("products"),
  MONGO_SVC_CATALOG_USER: z.string().default("svc_catalog"),
  MONGO_SVC_CATALOG_PASSWORD: z.string().min(1, "mot de passe MongoDB de svc_catalog manquant"),
  MONGO_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  MONGO_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),

  // PostgreSQL : UNIQUEMENT ops.app_logs (traçabilité des refus 401/403).
  // Le catalogue n'a aucun schéma PostgreSQL : ses produits sont dans MongoDB.
  POSTGRES_HOST: z.string().default("postgres"),
  POSTGRES_PORT: z.coerce.number().int().default(5432),
  POSTGRES_DB: z.string().default("market"),
  PG_SVC_CATALOG_USER: z.string().default("svc_catalog"),
  PG_SVC_CATALOG_PASSWORD: z.string().min(1, "mot de passe du rôle svc_catalog manquant"),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(20).default(4),
  PG_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(3_000),

  JWKS_URL: optionalUrl(),
  JWT_PUBLIC_KEY: optionalText(),
  JWT_PUBLIC_KEY_PATH: optionalText(),
  JWT_ISSUER: z.string().default("market-auth"),
  JWT_AUDIENCE: z.string().default("market"),
  AUTH_DISABLED: envBoolean(false),

  // Jeton technique du catalogue : utilisé pour appeler le Stock à la création
  // ou à la suppression d'un produit (saga createProduct / deleteProduct).
  AUTH_SERVICE_URL: z.string().url().default("http://auth-service:3000"),
  STOCK_SERVICE_URL: z.string().url().default("http://stock-service:3000"),
  SVC_CLIENT_ID: z.string().default("svc-catalog"),
  SVC_CLIENT_SECRET: optionalText(),

  // Résilience des appels sortants (timeout, retry, circuit breaker, bulkhead).
  HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(2_000),
  HTTP_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  HTTP_RETRY_BASE_MS: z.coerce.number().int().positive().default(100),
  CIRCUIT_ERROR_THRESHOLD_PCT: z.coerce.number().int().min(1).max(100).default(50),
  CIRCUIT_RESET_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  CIRCUIT_VOLUME_THRESHOLD: z.coerce.number().int().min(1).default(5),
  BULKHEAD_MAX_CONCURRENT: z.coerce.number().int().min(1).default(20),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  OTEL_EXPORTER_OTLP_ENDPOINT: optionalUrl(),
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
  // L'introspection expose tout le schéma : acceptable en local, pas en production.
  if (env.EXPOSE_DOCS && env.NODE_ENV === "production") {
    throw new Error("EXPOSE_DOCS=true (introspection GraphQL) est interdit avec NODE_ENV=production.");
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

export function mongoUri(e: Env = env()): string {
  const user = encodeURIComponent(e.MONGO_SVC_CATALOG_USER);
  const password = encodeURIComponent(e.MONGO_SVC_CATALOG_PASSWORD);
  // authSource = base du catalogue : l'utilisateur applicatif y est défini
  // (data/mongodb/init/02_app_user.js), pas dans `admin`.
  return `mongodb://${user}:${password}@${e.MONGO_HOST}:${e.MONGO_PORT}/${e.MONGO_DB}?authSource=${e.MONGO_DB}`;
}
