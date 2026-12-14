/**
 * Typed domain errors. Each carries a stable machine `code` for clients and a
 * `kind` that the HTTP boundary maps to a status code, so the domain never
 * imports anything HTTP-specific.
 */
export type ErrorKind =
  | "BAD_REQUEST"
  | "VALIDATION"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNPROCESSABLE";

export type ValidationIssue = { readonly path: string; readonly message: string };

/** Base class of every expected, client-facing error. */
export abstract class DomainError extends Error {
  abstract readonly kind: ErrorKind;
  abstract readonly code: string;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The request body is not JSON or not an object. */
export class BadRequestError extends DomainError {
  readonly kind = "BAD_REQUEST";
  readonly code = "INVALID_JSON";
}

/** Input failed schema validation; `issues` lists each field problem. */
export class ValidationError extends DomainError {
  readonly kind = "VALIDATION";
  readonly code = "VALIDATION_FAILED";

  constructor(readonly issues: readonly ValidationIssue[]) {
    super("Los datos enviados no son válidos.");
  }
}

/** No valid session. */
export class AuthenticationError extends DomainError {
  readonly kind = "UNAUTHENTICATED";
  readonly code = "UNAUTHENTICATED";

  constructor() {
    super("Inicia sesión para continuar.");
  }
}

/**
 * Login failed. A single error for unknown e-mail, wrong password and inactive
 * user so the response never reveals which accounts exist.
 */
export class InvalidCredentialsError extends DomainError {
  readonly kind = "UNAUTHENTICATED";
  readonly code = "INVALID_CREDENTIALS";

  constructor() {
    super("Correo o contraseña incorrectos.");
  }
}

/** Authenticated, but the role does not allow the action. */
export class ForbiddenError extends DomainError {
  readonly kind = "FORBIDDEN";
  readonly code = "FORBIDDEN";

  constructor() {
    super("Tu rol no permite realizar esta acción.");
  }
}

/** A referenced resource does not exist. */
export class NotFoundError extends DomainError {
  readonly kind = "NOT_FOUND";
  readonly code = "NOT_FOUND";
}

/** The request conflicts with the current state; `code` names the conflict (e.g. PRICE_CHANGED). */
export class ConflictError extends DomainError {
  readonly kind = "CONFLICT";

  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Well-formed but semantically unacceptable (e.g. IDEMPOTENCY_KEY_REUSED). */
export class UnprocessableError extends DomainError {
  readonly kind = "UNPROCESSABLE";

  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Signed in with a temporary password (D-043): until it is replaced, the API
 * answers 403 to everything but the account's own password change.
 */
export class PasswordChangeRequiredError extends DomainError {
  readonly kind = "FORBIDDEN";
  readonly code = "PASSWORD_CHANGE_REQUIRED";

  constructor() {
    super("Antes de continuar, elige tu propia contraseña.");
  }
}
