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

// Réponse UNIQUE pour « email inconnu », « mot de passe faux » et « compte
// désactivé » : rien ne doit permettre de deviner quels comptes existent.
export class InvalidCredentialsError extends AppError {
  readonly status = 401;
  readonly type = `${BASE}/invalid-credentials`;
  readonly title = "Identifiants invalides";
  constructor() {
    super("Email ou mot de passe incorrect.");
  }
}

// Même corps que ci-dessus, quel que soit l'état réel du compte : le délai n'est
// renvoyé que dans l'en-tête Retry-After.
export class TooManyAttemptsError extends AppError {
  readonly status = 429;
  readonly type = `${BASE}/too-many-attempts`;
  readonly title = "Trop de tentatives";
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super("Trop de tentatives de connexion. Réessayez plus tard.");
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
  readonly type = `${BASE}/service-unavailable`;
  readonly title = "Service indisponible";
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 5, extensions?: ProblemExtensions) {
    super(message, extensions);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
