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
  SERVICE_NAME: z.string().default("auth-service"),
  SERVICE_VERSION: z.string().default("1.0.0"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("0.0.0.0"),
  OPENAPI_CONTRACT: z.string().default("/app/contracts/openapi/auth.v1.yaml"),
  EXPOSE_DOCS: envBoolean(true),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  POSTGRES_HOST: z.string().default("postgres"),
  POSTGRES_PORT: z.coerce.number().int().default(5432),
  POSTGRES_DB: z.string().default("market"),
  PG_SVC_AUTH_USER: z.string().default("svc_auth"),
  PG_SVC_AUTH_PASSWORD: z.string().min(1, "mot de passe du rôle svc_auth manquant"),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(20).default(8),
  PG_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),

  // Ce service SIGNE les jetons : il a besoin de la clé privée, les autres
  // services n'ont que la clé publique (via /.well-known/jwks.json).
  JWT_PRIVATE_KEY: z.string().optional(),
  JWT_PRIVATE_KEY_PATH: z.string().default("/app/secrets/jwt/jwt-private.pem"),
  JWT_PUBLIC_KEY: z.string().optional(),
  JWT_PUBLIC_KEY_PATH: z.string().default("/app/secrets/jwt/jwt-public.pem"),
  // Identifie la clé dans la JWKS : permet une rotation sans invalider les
  // jetons déjà émis (deux clés publiées le temps de la transition).
  JWT_KEY_ID: z.string().default("market-2026-11"),
  JWT_ISSUER: z.string().default("market-auth"),
  JWT_AUDIENCE: z.string().default("market"),
  ACCESS_TOKEN_TTL_S: z.coerce.number().int().positive().max(3_600).default(900),
  REFRESH_TOKEN_TTL_S: z.coerce.number().int().positive().default(28_800),

  // Anti-force brute : au-delà de MAX_FAILED_LOGINS échecs consécutifs, le
  // compte est verrouillé LOCKOUT_MINUTES minutes.
  MAX_FAILED_LOGINS: z.coerce.number().int().min(1).max(20).default(5),
  LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1_440).default(15),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),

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
  return parsed.data;
}

export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

export function resetEnvCache(): void {
  cached = undefined;
}
