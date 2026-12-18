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

// draft-ietf-httpapi-idempotency-key-header : même clé + corps différent = 422.
export class IdempotencyKeyReuseError extends AppError {
  readonly status = 422;
  readonly type = `${BASE}/idempotency-key-reuse`;
  readonly title = "Clé d'idempotence réutilisée";
  constructor() {
    super("Cette Idempotency-Key a déjà servi pour un corps différent.");
  }
}

// Même clé, tentative encore en cours : on ne devine pas son issue.
export class RequestInProgressError extends AppError {
  readonly status = 409;
  readonly type = `${BASE}/request-in-progress`;
  readonly title = "Requête déjà en cours";
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds = 2) {
    super("Un paiement portant cette Idempotency-Key est en cours de traitement.");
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

export class InvalidStateError extends AppError {
  readonly status = 409;
  readonly type = `${BASE}/invalid-state`;
  readonly title = "Transition impossible";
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

export class ServiceUnavailableError extends AppError {
  readonly status = 503;
  readonly type = `${BASE}/payment-provider-unavailable`;
  readonly title = "Prestataire de paiement indisponible";
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 5, extensions?: ProblemExtensions) {
    super(message, extensions);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
