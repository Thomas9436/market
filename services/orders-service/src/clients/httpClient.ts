import { Agent, request } from "undici";
import CircuitBreaker from "opossum";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { circuitState, dependencyCalls } from "../config/metrics.js";
import { DependencyUnavailableError } from "../exceptions/errors.js";

export interface HttpResponse<T> {
  status: number;
  body: T;
}

export interface CallOptions {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  // Un appel idempotent peut être rejoué sans risque : c'est la SEULE condition
  // pour autoriser un retry (rejouer un POST non idempotent créerait un doublon).
  idempotent?: boolean;
  // Codes qui sont des réponses métier légitimes : ils ne doivent ni déclencher
  // de retry ni compter comme échec pour le circuit breaker.
  expectedStatuses?: readonly number[];
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class ServiceClient {
  private readonly breaker: CircuitBreaker<[CallOptions], HttpResponse<unknown>>;
  // Pool de connexions propre à la dépendance, avec un délai de connexion
  // borné : un service arrêté doit échouer vite, pas au bout du DNS.
  private readonly agent: Agent;
  private inFlight = 0;

  constructor(
    readonly name: string,
    private readonly baseUrl: string,
  ) {
    const e = env();
    this.agent = new Agent({ connect: { timeout: e.HTTP_CONNECT_TIMEOUT_MS } });
    this.breaker = new CircuitBreaker((options: CallOptions) => this.callWithRetries(options), {
      timeout: e.HTTP_TIMEOUT_MS * (e.HTTP_RETRIES + 1) + 500,
      errorThresholdPercentage: e.CIRCUIT_ERROR_THRESHOLD_PCT,
      resetTimeout: e.CIRCUIT_RESET_TIMEOUT_MS,
      volumeThreshold: e.CIRCUIT_VOLUME_THRESHOLD,
      rollingCountTimeout: e.CIRCUIT_ROLLING_WINDOW_MS,
      name,
    });

    circuitState.set({ dependency: name }, 0);
    this.breaker.on("open", () => {
      circuitState.set({ dependency: name }, 1);
      logger().error({ dependency: name }, "Circuit ouvert : appels refusés immédiatement");
    });
    this.breaker.on("halfOpen", () => circuitState.set({ dependency: name }, 2));
    this.breaker.on("close", () => {
      circuitState.set({ dependency: name }, 0);
      logger().info({ dependency: name }, "Circuit refermé");
    });
  }

  get state(): "closed" | "open" | "halfOpen" {
    if (this.breaker.opened) return "open";
    if (this.breaker.halfOpen) return "halfOpen";
    return "closed";
  }

  async call<T>(options: CallOptions): Promise<HttpResponse<T>> {
    const e = env();
    // Bulkhead : au-delà de la limite, on refuse tout de suite. Sans cela, une
    // dépendance lente ferait s'accumuler les requêtes jusqu'à saturer ce service.
    if (this.inFlight >= e.BULKHEAD_MAX_CONCURRENT) {
      dependencyCalls.inc({ dependency: this.name, result: "bulkhead_rejected" });
      throw new DependencyUnavailableError(
        this.name,
        `Trop d'appels simultanés vers ${this.name} (${e.BULKHEAD_MAX_CONCURRENT} au maximum).`,
        { retryAfterSeconds: 1, circuitState: this.state },
      );
    }
    this.inFlight += 1;
    try {
      const result = (await this.breaker.fire(options)) as HttpResponse<T>;
      dependencyCalls.inc({ dependency: this.name, result: "ok" });
      return result;
    } catch (err) {
      if (this.breaker.opened) {
        dependencyCalls.inc({ dependency: this.name, result: "circuit_open" });
        throw new DependencyUnavailableError(
          this.name,
          `Circuit ouvert vers ${this.name} : appel impossible pour le moment.`,
          { retryAfterSeconds: Math.ceil(env().CIRCUIT_RESET_TIMEOUT_MS / 1000), circuitState: "open" },
        );
      }
      dependencyCalls.inc({ dependency: this.name, result: "error" });
      if (err instanceof DependencyUnavailableError) throw err;
      throw new DependencyUnavailableError(
        this.name,
        `${this.name} injoignable : ${(err as Error).message}`,
        { circuitState: this.state },
      );
    } finally {
      this.inFlight -= 1;
    }
  }

  private async callWithRetries(options: CallOptions): Promise<HttpResponse<unknown>> {
    const e = env();
    const attempts = options.idempotent ? e.HTTP_RETRIES + 1 : 1;
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await this.callOnce(options);
      } catch (err) {
        lastError = err as Error;
        if (attempt === attempts) break;
        // Backoff exponentiel + jitter : sans le jitter, tous les clients
        // réessaieraient en même temps et achèveraient le service qui redémarre.
        const backoff = e.HTTP_RETRY_BASE_MS * 2 ** (attempt - 1);
        const jitter = Math.random() * backoff;
        await sleep(backoff + jitter);
        logger().warn(
          { dependency: this.name, attempt, err: lastError.message },
          "Nouvelle tentative après échec",
        );
      }
    }
    throw lastError ?? new Error(`Échec de l'appel à ${this.name}`);
  }

  private async callOnce(options: CallOptions): Promise<HttpResponse<unknown>> {
    const e = env();
    const res = await request(`${this.baseUrl}${options.path}`, {
      method: options.method,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      headersTimeout: e.HTTP_TIMEOUT_MS,
      bodyTimeout: e.HTTP_TIMEOUT_MS,
      dispatcher: this.agent,
    });

    const text = await res.body.text();
    const body = text ? (JSON.parse(text) as unknown) : undefined;

    const expected = options.expectedStatuses ?? [];
    if (res.statusCode >= 500 && !expected.includes(res.statusCode)) {
      throw new Error(`${this.name} a répondu ${res.statusCode}`);
    }
    return { status: res.statusCode, body };
  }
}
