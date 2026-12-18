// ⚠️ SERVEUR UNIQUEMENT. Ce fichier détient le secret du compte technique de la
// boutique : il ne doit jamais être importé par un composant client. Il n'est
// utilisé que par les route handlers de src/app/api/.
//
// Règle d'architecture du projet : la boutique n'appelle QUE la gateway, jamais
// un microservice en direct.

interface ServiceTokenResponse {
  tokenType: string;
  accessToken: string;
  expiresIn: number;
  scopes: string[];
}

interface JetonEnCache {
  valeur: string;
  expireLe: number;
}

let cache: JetonEnCache | undefined;

/** Marge avant expiration : on redemande un jeton un peu avant la fin. */
const MARGE_MS = 30_000;

export interface GatewayConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  timeoutMs: number;
}

export function gatewayConfig(): GatewayConfig {
  const baseUrl = process.env.GATEWAY_URL;
  const clientId = process.env.SHOP_CLIENT_ID;
  const clientSecret = process.env.SHOP_CLIENT_SECRET;

  if (!baseUrl || !clientId || !clientSecret) {
    throw new Error(
      "GATEWAY_URL, SHOP_CLIENT_ID et SHOP_CLIENT_SECRET sont obligatoires : " +
        "lancez « python3 market.py env » (valeurs dans secrets/SECRETS.md).",
    );
  }
  return {
    baseUrl: baseUrl.replace(/\/$/, ""),
    clientId,
    clientSecret,
    timeoutMs: Number(process.env.GATEWAY_TIMEOUT_MS ?? 5000),
  };
}

/** Oublie le jeton en cache (tests, et rotation du secret). */
export function resetServiceToken(): void {
  cache = undefined;
}

/**
 * Jeton technique du compte `svc-shop` (rôle `service_account`), obtenu en
 * client_credentials auprès d'auth-service À TRAVERS la gateway. Mis en cache
 * jusqu'à son expiration : le TTL est court (5 min par défaut).
 */
export async function serviceToken(): Promise<string> {
  if (cache && Date.now() < cache.expireLe) return cache.valeur;

  const { baseUrl, clientId, clientSecret, timeoutMs } = gatewayConfig();
  const res = await fetch(`${baseUrl}/v1/auth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ grantType: "client_credentials", clientId, clientSecret }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  if (!res.ok) {
    // Le secret ne doit jamais finir dans un log : on ne journalise que le code.
    throw new Error(`Jeton technique refusé par la gateway (${res.status}).`);
  }

  const body = (await res.json()) as ServiceTokenResponse;
  if (!body.accessToken) throw new Error("Réponse de jeton sans accessToken.");

  cache = {
    valeur: body.accessToken,
    expireLe: Date.now() + body.expiresIn * 1000 - MARGE_MS,
  };
  return cache.valeur;
}

/**
 * Appel REST à la gateway avec le jeton technique. Renvoie la `Response` brute :
 * c'est à l'appelant de décider ce que vaut un 404 (produit sans stock) ou un
 * 503 (Stock indisponible), ces cas n'ont pas le même sens pour la vitrine.
 *
 * `delaiMs` remplace le délai par défaut (`GATEWAY_TIMEOUT_MS`) pour un appel
 * qui a le droit d'être plus long, comme le passage de commande.
 */
export async function gatewayFetch(
  path: string,
  init?: RequestInit,
  delaiMs?: number,
): Promise<Response> {
  const { baseUrl, timeoutMs: parDefaut } = gatewayConfig();
  const timeoutMs = delaiMs ?? parDefaut;
  const token = await serviceToken();

  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.headers ?? {}),
      authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  // 401 : jeton expiré entre la mise en cache et l'appel. On le jette pour que
  // la tentative suivante en redemande un.
  if (res.status === 401) resetServiceToken();
  return res;
}

export interface GraphQLReply<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[];
}

/** Envoie une requête GraphQL au catalogue via la gateway (`POST /graphql`). */
export async function gatewayGraphQL<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const { baseUrl, timeoutMs } = gatewayConfig();
  const token = await serviceToken();

  const res = await fetch(`${baseUrl}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  // 401 : jeton expiré entre la mise en cache et l'appel. On le jette pour que
  // la tentative suivante en redemande un.
  if (res.status === 401) {
    resetServiceToken();
    throw new Error("Jeton technique rejeté (401) : nouvelle tentative nécessaire.");
  }

  const reply = (await res.json()) as GraphQLReply<T>;
  if (reply.errors?.length) {
    const premiere = reply.errors[0];
    throw new Error(premiere?.extensions?.code ?? premiere?.message ?? "Erreur GraphQL");
  }
  if (!reply.data) throw new Error("Réponse GraphQL sans données.");
  return reply.data;
}
