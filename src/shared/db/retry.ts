import { LocalDatabaseRestartRequiredError, WriteLockReentryError, WriteLockTimeoutError } from "@/shared/db/local-write-guard";
import { LeaseLostError, UnexpectedRowCountError } from "@/shared/db/guards";
import { DomainError } from "@/shared/errors";

/**
 * The transaction body finished but COMMIT failed: the write may or may not be
 * durable (e.g. the connection to Turso dropped mid-commit). Never retried
 * blindly; the caller must verify what is in the database (D-008).
 */
export class CommitAmbiguousError extends Error {
  constructor(cause: unknown) {
    super("COMMIT outcome is unknown", { cause });
    this.name = "CommitAmbiguousError";
  }
}

/** SQLite lock contention: another writer holds the database. */
const LOCK_CODES = new Set(["SQLITE_BUSY", "SQLITE_LOCKED"]);

/** Transport failures of the libSQL remote protocol and of Node sockets. */
const NETWORK_CODES = new Set([
  "HRANA_WEBSOCKET_ERROR",
  "HRANA_CLOSED_ERROR",
  "SERVER_ERROR",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/**
 * True only for transient failures that happened before COMMIT: lock
 * contention and network errors. Business, constraint, lease and row-count
 * errors are never retryable, nor is an ambiguous COMMIT. Neither is a local
 * client that hit lock contention: retrying on it could reuse a contaminated
 * connection (D-019), so retries only help the remote HTTP/WS transport.
 */
export function isRetryableWriteError(error: unknown): boolean {
  // Drizzle wraps driver errors in DrizzleQueryError; inspect the cause chain.
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth++) {
    if (
      current instanceof DomainError ||
      current instanceof CommitAmbiguousError ||
      current instanceof LeaseLostError ||
      current instanceof UnexpectedRowCountError ||
      current instanceof LocalDatabaseRestartRequiredError ||
      current instanceof WriteLockReentryError ||
      current instanceof WriteLockTimeoutError
    )
      return false;
    const { code, extendedCode, message } = current as { code?: unknown; extendedCode?: unknown; message?: unknown };
    if (typeof code === "string" && (LOCK_CODES.has(code) || NETWORK_CODES.has(code))) return true;
    if (typeof extendedCode === "string" && /^SQLITE_(BUSY|LOCKED)/.test(extendedCode)) return true;
    if (typeof message === "string" && /database (table )?is locked|fetch failed/i.test(message)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export type RetryOptions<T> = {
  /** Total attempts including the first (default 3). */
  maxAttempts?: number;
  /** Base delay before attempt n+1, in ms (default 50/150/400). */
  delaysMs?: readonly number[];
  /** Random extra delay added to each wait, in ms (default up to 25). */
  jitterMs?: number;
  /**
   * Called on an ambiguous COMMIT: returns the committed result if the write is
   * found (e.g. the sale exists), or undefined. It is never followed by a retry.
   */
  verifyCommitted?: () => Promise<T | undefined>;
  /** Injectable wait, so tests control time and interleavings. */
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a write, retrying only transient pre-COMMIT failures with backoff and
 * jitter. `fn` may run more than once, so it must not have effects outside
 * the transaction it opens.
 */
export async function withWriteRetry<T>(
  fn: (attempt: number) => Promise<T>,
  {
    maxAttempts = 3,
    delaysMs = [50, 150, 400],
    jitterMs = 25,
    verifyCommitted,
    sleep = defaultSleep,
  }: RetryOptions<T> = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (error instanceof CommitAmbiguousError) {
        const committed = verifyCommitted ? await verifyCommitted() : undefined;
        if (committed !== undefined) return committed;
        throw error;
      }
      if (attempt >= maxAttempts || !isRetryableWriteError(error)) throw error;
      const base = delaysMs[Math.min(attempt - 1, delaysMs.length - 1)] ?? 0;
      await sleep(base + Math.floor(Math.random() * (jitterMs + 1)));
    }
  }
}
