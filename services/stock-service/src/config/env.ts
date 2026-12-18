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
  SERVICE_NAME: z.string().default("stock-service"),
  SERVICE_VERSION: z.string().default("1.0.0"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("0.0.0.0"),
  OPENAPI_CONTRACT: z.string().default("/app/contracts/openapi/stock.v1.yaml"),
  EXPOSE_DOCS: envBoolean(true),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  POSTGRES_HOST: z.string().default("postgres"),
  POSTGRES_PORT: z.coerce.number().int().default(5432),
  POSTGRES_DB: z.string().default("market"),
  PG_SVC_INVENTORY_USER: z.string().default("svc_inventory"),
  PG_SVC_INVENTORY_PASSWORD: z.string().min(1, "mot de passe du rôle svc_inventory manquant"),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(20).default(8),
  PG_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),

  JWKS_URL: z.string().url().optional(),
  JWT_PUBLIC_KEY: z.string().optional(),
  JWT_PUBLIC_KEY_PATH: z.string().optional(),
  JWT_ISSUER: z.string().default("market-auth"),
  JWT_AUDIENCE: z.string().default("market"),
  AUTH_DISABLED: envBoolean(false),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  OTEL_ENABLED: envBoolean(false),

  RESERVATION_TTL_MINUTES: z.coerce.number().int().positive().default(15),

  // Publication des événements de stock (motif outbox, ADR-006). Désactivée par
  // défaut : les tests et un démarrage sans broker ne doivent pas en dépendre.
  KAFKA_ENABLED: envBoolean(false),
  KAFKA_BROKERS: z.string().default("kafka:9092"),
  KAFKA_CLIENT_ID: z.string().default("stock-service"),
  KAFKA_TOPIC_STOCK: z.string().default("market.stock.events"),
  KAFKA_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(3_000),
  KAFKA_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(100).default(1_000),
  OUTBOX_RELAY_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(100),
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
  return env;
}

export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

export function resetEnvCache(): void {
  cached = undefined;
}
