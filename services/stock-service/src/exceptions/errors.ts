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

export class ConflictError extends AppError {
  readonly status = 409;
  readonly type: string;
  readonly title: string;
  constructor(message: string, opts: { type?: string; title?: string; extensions?: ProblemExtensions } = {}) {
    super(message, opts.extensions);
    this.type = opts.type ?? `${BASE}/conflict`;
    this.title = opts.title ?? "Conflit";
  }
}

export class InsufficientStockError extends AppError {
  readonly status = 409;
  readonly type = `${BASE}/insufficient-stock`;
  readonly title = "Stock insuffisant";
  constructor(shortages: readonly { productId: number; requested: number; available: number }[]) {
    const first = shortages[0];
    const detail = first
      ? `${first.productId} : ${first.requested} demandé(s), ${first.available} disponible. ` +
        "Aucune réservation effectuée."
      : "Stock insuffisant. Aucune réservation effectuée.";
    super(detail, { shortages: shortages.map((s) => ({ ...s })) });
  }
}

export class StockInUseError extends AppError {
  readonly status = 409;
  readonly type = `${BASE}/stock-in-use`;
  readonly title = "Produit encore utilisé";
  constructor(productId: number, activeReservations: number) {
    super(
      `${activeReservations} réservation(s) active(s) sur ${productId} : suppression refusée, ` +
        "archivez le produit.",
      { productId, activeReservations },
    );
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

export class VersionConflictError extends AppError {
  readonly status = 412;
  readonly type = `${BASE}/version-conflict`;
  readonly title = "Version obsolète";
  constructor(provided: number, current: number) {
    super(`If-Match ${provided} mais la version actuelle est ${current} : relisez la ressource.`, {
      providedVersion: provided,
      currentVersion: current,
    });
  }
}

export class PreconditionRequiredError extends AppError {
  readonly status = 428;
  readonly type = `${BASE}/precondition-required`;
  readonly title = "En-tête If-Match requis";
  constructor() {
    super("L'en-tête If-Match (version de la ligne) est obligatoire pour écrire.");
  }
}

export class ServiceUnavailableError extends AppError {
  readonly status = 503;
  readonly type = `${BASE}/service-unavailable`;
  readonly title = "Service indisponible";
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 5, extensions?: ProblemExtensions) {
    super(message, extensions);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
