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
  SERVICE_NAME: z.string().default("payment-service"),
  SERVICE_VERSION: z.string().default("1.0.0"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("0.0.0.0"),
  OPENAPI_CONTRACT: z.string().default("/app/contracts/openapi/payment.v1.yaml"),
  EXPOSE_DOCS: envBoolean(true),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  POSTGRES_HOST: z.string().default("postgres"),
  POSTGRES_PORT: z.coerce.number().int().default(5432),
  POSTGRES_DB: z.string().default("market"),
  PG_SVC_PAYMENTS_USER: z.string().default("svc_payments"),
  PG_SVC_PAYMENTS_PASSWORD: z.string().min(1, "mot de passe du rôle svc_payments manquant"),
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

  // Règle métier : au-dessus de ce montant, le paiement est refusé.
  PAYMENT_MAX_AMOUNT_CENTS: z.coerce.number().int().positive().default(20_000),
  // Score de risque au-delà duquel on refuse, indépendamment du montant.
  PAYMENT_RISK_THRESHOLD: z.coerce.number().min(0).max(1).default(0.95),
  // Simulation de panne : latence ajoutée et taux d'échec provoqué.
  PAYMENT_LATENCY_MS: z.coerce.number().int().min(0).max(30_000).default(0),
  PAYMENT_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0),
  // Au-delà de ce délai, une tentative « en cours » est considérée abandonnée
  // et la clé d'idempotence redevient utilisable.
  PAYMENT_PENDING_TIMEOUT_S: z.coerce.number().int().positive().default(60),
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
  if (env.PAYMENT_FAILURE_RATE > 0 && env.NODE_ENV === "production") {
    throw new Error("PAYMENT_FAILURE_RATE > 0 est interdit avec NODE_ENV=production.");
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
