const BASE = "https://market.local/problems";

export interface ProblemExtensions {
  [key: string]: unknown;
}

export abstract class AppError extends Error {
  abstract readonly status: number;
  abstract readonly type: string;
  abstract readonly title: string;
  readonly extensions: ProblemExtensions;

  protected constructor(message: string, extensions: ProblemExtensions = {}) {
    super(message);
    this.name = new.target.name;
    this.extensions = extensions;
  }
}

export class BadRequestError extends AppError {
  readonly status = 400;
  readonly type = `${BASE}/validation-error`;
  readonly title = "Requête invalide";
  constructor(message: string, extensions?: ProblemExtensions) {
    super(message, extensions);
  }
}

export class IdempotencyKeyMissingError extends AppError {
  readonly status = 400;
  readonly type = `${BASE}/idempotency-key-missing`;
  readonly title = "En-tête Idempotency-Key requis";
  constructor(route: string) {
    super(`${route} exige l'en-tête Idempotency-Key.`);
  }
}

export class IdempotencyKeyReuseError extends AppError {
  readonly status = 422;
  readonly type = `${BASE}/idempotency-key-reuse`;
  readonly title = "Clé d'idempotence réutilisée";
  constructor() {
    super("Cette Idempotency-Key a déjà servi pour un corps différent.");
  }
}

export class RequestInProgressError extends AppError {
  readonly status = 409;
  readonly type = `${BASE}/request-in-progress`;
  readonly title = "Requête déjà en cours";
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds = 2) {
    super("Une requête portant cette Idempotency-Key est en cours de traitement.");
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class UnauthorizedError extends AppError {
  readonly status = 401;
  readonly type = `${BASE}/unauthorized`;
  readonly title = "Authentification requise";
  constructor(message = "Jeton Bearer absent ou invalide.") {
    super(message);
  }
}

export class ForbiddenError extends AppError {
  readonly status = 403;
  readonly type = `${BASE}/forbidden`;
  readonly title = "Accès refusé";
  constructor(requiredRoles: readonly string[]) {
    super(`Rôle requis : ${requiredRoles.join(", ")}.`, { requiredRoles: [...requiredRoles] });
  }
}

export class NotFoundError extends AppError {
  readonly status = 404;
  readonly type = `${BASE}/not-found`;
  readonly title = "Ressource inconnue";
  constructor(message: string) {
    super(message);
  }
}

export class InsufficientStockError extends AppError {
  readonly status = 409;
  readonly type = `${BASE}/insufficient-stock`;
  readonly title = "Stock insuffisant";
  constructor(detail: string, shortages?: unknown) {
    super(detail, shortages ? { shortages } : {});
  }
}

export class ProductUnavailableError extends AppError {
  readonly status = 422;
  readonly type = `${BASE}/product-unavailable`;
  readonly title = "Produit indisponible";
  constructor(message: string, extensions?: ProblemExtensions) {
    super(message, extensions);
  }
}

export class ConstraintViolationError extends AppError {
  readonly status = 409;
  readonly type = `${BASE}/constraint-violation`;
  readonly title = "Opération impossible";
  constructor(constraint: string | undefined) {
    super(`Contrainte de cohérence refusée par la base (${constraint ?? "CHECK"}).`, {
      constraint: constraint ?? null,
    });
  }
}

// Dépendance injoignable OU circuit ouvert : on répond tout de suite, sans
// attendre le timeout d'un service qu'on sait indisponible.
export class DependencyUnavailableError extends AppError {
  readonly status = 503;
  readonly type = `${BASE}/dependency-unavailable`;
  readonly title = "Service indisponible";
  readonly retryAfterSeconds: number;
  constructor(
    dependency: string,
    detail: string,
    opts: { retryAfterSeconds?: number; circuitState?: string } = {},
  ) {
    super(detail, { dependency, circuitState: opts.circuitState ?? "closed" });
    this.retryAfterSeconds = opts.retryAfterSeconds ?? 5;
  }
}

export class ServiceUnavailableError extends AppError {
  readonly status = 503;
  readonly type = `${BASE}/service-unavailable`;
  readonly title = "Service indisponible";
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 5) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
