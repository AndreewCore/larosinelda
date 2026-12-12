import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import {
  BadRequestError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  TooManyLoginAttemptsError,
  UnprocessableError,
  ValidationError,
  type ErrorKind,
} from "@/shared/errors";

/** HTTP status for each domain error kind. */
const STATUS_BY_KIND: Record<ErrorKind, number> = {
  BAD_REQUEST: 400,
  VALIDATION: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE: 422,
  TOO_MANY_REQUESTS: 429,
};

/** Uniform error body: `{ error: { code, message, issues? } }`. */
export type ErrorBody = {
  error: { code: string; message: string; issues?: ValidationError["issues"] };
};

/** Maps a domain error to its uniform JSON response. */
export function errorResponse(error: DomainError, init?: ResponseInit): Response {
  const body: ErrorBody = { error: { code: error.code, message: error.message } };
  if (error instanceof ValidationError) body.error.issues = error.issues;
  const headers = new Headers(init?.headers);
  if (error instanceof TooManyLoginAttemptsError) headers.set("Retry-After", String(error.retryAfterS));
  return Response.json(body, { ...init, headers, status: STATUS_BY_KIND[error.kind] });
}

/** Generic 500 that never leaks internals (stack, SQL, driver messages). */
export function internalErrorResponse(): Response {
  const body: ErrorBody = {
    error: { code: "INTERNAL_ERROR", message: "Ocurrió un error inesperado. Intenta de nuevo." },
  };
  return Response.json(body, { status: 500 });
}

/** Converts Zod issues to the dotted-path form used in error bodies. */
export function toValidationError(error: z.ZodError): ValidationError {
  return new ValidationError(
    error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
  );
}

/**
 * Validates a value against a schema, throwing a typed `ValidationError`.
 * Schemas are expected to be strict so unknown fields are rejected, not ignored.
 */
export function validate<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw toValidationError(parsed.error);
  return parsed.data;
}

/** Reads a JSON body and validates it; malformed JSON is a 400, invalid shape a 422. */
export async function parseJsonBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new BadRequestError("El cuerpo de la petición no es JSON válido.");
  }
  return validate(schema, raw);
}

/**
 * Parses a numeric id from a route segment. Anything that is not a positive
 * integer is a 404 (no such resource can exist), not a validation error.
 */
export function parseIdParam(value: string, message = "El recurso no existe."): number {
  const id = /^[1-9]\d{0,15}$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(id)) throw new NotFoundError(message);
  return id;
}

/**
 * Reads the single file field `field` of a multipart body. The declared
 * length is checked first so an oversized upload is refused before it is
 * buffered in memory.
 */
export async function readUploadedImage(request: Request, field: string, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  // The multipart envelope adds a few hundred bytes around the file itself.
  if (declared > maxBytes + 16 * 1024) throw new UnprocessableError("IMAGE_TOO_LARGE", "La imagen supera el máximo de 4 MB.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new BadRequestError("Se esperaba un formulario multipart con el archivo.");
  }
  const file = form.get(field);
  if (!(file instanceof Blob)) {
    throw new ValidationError([{ path: field, message: "Adjunta un archivo de imagen." }]);
  }
  return new Uint8Array(await file.arrayBuffer());
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Rejects cross-site state-changing requests. `sameSite=lax` already keeps the
 * session cookie off cross-site POSTs; checking `Origin` also covers the login
 * endpoint, which has no session yet. Requests without `Origin` (non-browser
 * clients) are allowed because they cannot carry a victim's cookies.
 */
export function assertSameOrigin(request: Request): void {
  if (SAFE_METHODS.has(request.method)) return;
  const origin = request.headers.get("origin");
  if (origin === null) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ForbiddenError();
  }
  if (host === null || originHost !== host) throw new ForbiddenError();
}

type Handler<C> = (request: Request, context: C) => Promise<Response>;

/**
 * Wraps a Route Handler so every expected error becomes the uniform JSON
 * response and anything else a logged, opaque 500.
 */
export function handleRoute<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (request, context) => {
    try {
      assertSameOrigin(request);
      return await handler(request, context);
    } catch (error) {
      if (error instanceof DomainError) return errorResponse(error);
      // Errors Next throws on purpose go back to Next: redirect()/notFound(),
      // dynamic bailouts and, while `next build` tries to prerender a GET, the
      // rejection of cookies()/headers() once the prerender is abandoned. That
      // last one is how a route that reads the session is left to request time;
      // logging it as "unexpected" was noise in every build.
      unstable_rethrow(error);
      console.error("[route] unexpected error", error);
      return internalErrorResponse();
    }
  };
}
