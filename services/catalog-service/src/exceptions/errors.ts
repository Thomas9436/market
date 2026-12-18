// Erreurs métier du catalogue. `code` est renvoyé dans extensions.code de la
// réponse GraphQL (RFC 9457 n'existe pas en GraphQL : la convention est le code
// dans les extensions) et `status` sert aux réponses HTTP des sondes REST.
export abstract class AppError extends Error {
  abstract readonly status: number;
  abstract readonly code: string;
  readonly extensions: Record<string, unknown>;

  protected constructor(message: string, extensions: Record<string, unknown> = {}) {
    super(message);
    this.name = new.target.name;
    this.extensions = extensions;
  }
}

export class BadRequestError extends AppError {
  readonly status = 400;
  readonly code = "BAD_USER_INPUT";
  constructor(message: string, extensions?: Record<string, unknown>) {
    super(message, extensions);
  }
}

export class UnauthorizedError extends AppError {
  readonly status = 401;
  readonly code = "UNAUTHENTICATED";
  constructor(message = "Jeton Bearer absent ou invalide.") {
    super(message);
  }
}

export class ForbiddenError extends AppError {
  readonly status = 403;
  readonly code = "FORBIDDEN";
  constructor(requiredRoles: readonly string[], field?: string) {
    super(
      `Rôle requis : ${requiredRoles.join(", ")}.` + (field ? ` (champ « ${field} »)` : ""),
      { requiredRoles: [...requiredRoles], ...(field ? { field } : {}) },
    );
  }
}

export class NotFoundError extends AppError {
  readonly status = 404;
  readonly code = "PRODUCT_NOT_FOUND";
  constructor(productId: number) {
    super(`Produit ${productId} inconnu du catalogue.`, { productId });
  }
}

export class AlreadyExistsError extends AppError {
  readonly status = 409;
  readonly code = "PRODUCT_ALREADY_EXISTS";
  constructor(field: string, value: string | number) {
    super(`Un produit a déjà ce ${field} (${value}).`, { field, value });
  }
}

/**
 * Même clé d'idempotence, données différentes. 409 : la demande contredit un
 * état déjà enregistré — c'est le pendant du conflit sur `Idempotency-Key`
 * des contrats REST.
 */
export class RequestIdReusedError extends AppError {
  readonly status = 409;
  readonly code = "REQUEST_ID_REUSED";
  constructor(requestId: string) {
    super(
      `requestId « ${requestId} » a déjà servi pour une autre demande : ` +
        `utilisez une nouvelle clé, ou rejouez l'appel à l'identique.`,
      { requestId },
    );
  }
}

export class InvalidStateError extends AppError {
  readonly status = 409;
  readonly code = "INVALID_STATE";
  constructor(message: string, extensions?: Record<string, unknown>) {
    super(message, extensions);
  }
}

// Produit déjà commandé : le Stock refuse la suppression (409). On archive.
export class ProductHasHistoryError extends AppError {
  readonly status = 409;
  readonly code = "PRODUCT_HAS_HISTORY";
  constructor(productId: number, detail: string) {
    super(
      `${productId} a un historique de stock ou des réservations : suppression refusée. ` +
        `Archivez-le (archiveProduct) — ${detail}`,
      { productId },
    );
  }
}

export class DependencyUnavailableError extends AppError {
  readonly status = 503;
  readonly code = "DEPENDENCY_UNAVAILABLE";
  readonly retryAfterSeconds: number;
  constructor(
    dependency: string,
    message: string,
    options: { retryAfterSeconds?: number; circuitState?: string } = {},
  ) {
    super(message, {
      dependency,
      circuitState: options.circuitState ?? null,
      retryAfterSeconds: options.retryAfterSeconds ?? 5,
    });
    this.retryAfterSeconds = options.retryAfterSeconds ?? 5;
  }
}

export class ServiceUnavailableError extends AppError {
  readonly status = 503;
  readonly code = "SERVICE_UNAVAILABLE";
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 5) {
    super(message, { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
