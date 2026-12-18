import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { DependencyUnavailableError } from "../exceptions/errors.js";
import { ServiceClient } from "./httpClient.js";

interface TokenResponse {
  accessToken: string;
  expiresIn: number;
}

// Jeton technique mis en cache et renouvelé avant expiration : sans cache, la
// saga demanderait un jeton à chaque commande.
let cached: { token: string; expiresAt: number } | undefined;
// Demande de jeton en cours, partagée : à l'expiration du cache, 20 commandes
// simultanées demandaient chacune un jeton, débordaient le bulkhead vers
// auth-service (10 appels) et la moitié était refusée sans aucune panne
// (trouvé par `python market.py bulkhead`). Une seule demande part désormais.
let enCours: Promise<string> | undefined;
let client: ServiceClient | undefined;

const SAFETY_MARGIN_S = 30;

function getClient(): ServiceClient {
  client ??= new ServiceClient("auth-service", env().AUTH_SERVICE_URL);
  return client;
}

export function resetAuthClient(): void {
  cached = undefined;
  enCours = undefined;
  client = undefined;
}

export async function serviceToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.expiresAt - SAFETY_MARGIN_S > now) return cached.token;
  enCours ??= demanderJeton().finally(() => {
    enCours = undefined;
  });
  return enCours;
}

async function demanderJeton(): Promise<string> {
  const e = env();
  const now = Math.floor(Date.now() / 1000);

  if (!e.SVC_CLIENT_SECRET) {
    throw new DependencyUnavailableError(
      "auth-service",
      "SVC_CLIENT_SECRET absent : impossible d'obtenir un jeton technique.",
      { retryAfterSeconds: 30 },
    );
  }

  const res = await getClient().call<TokenResponse>({
    method: "POST",
    path: "/v1/auth/token",
    idempotent: true,
    body: {
      grantType: "client_credentials",
      clientId: e.SVC_CLIENT_ID,
      clientSecret: e.SVC_CLIENT_SECRET,
    },
  });
  if (res.status !== 200 || !res.body?.accessToken) {
    throw new DependencyUnavailableError(
      "auth-service",
      `Jeton technique refusé (${res.status}).`,
      { retryAfterSeconds: 30 },
    );
  }
  cached = { token: res.body.accessToken, expiresAt: now + res.body.expiresIn };
  logger().debug({ expiresIn: res.body.expiresIn }, "Jeton technique obtenu");
  return cached.token;
}

export function authCircuitState(): string {
  return getClient().state;
}
