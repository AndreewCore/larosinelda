/**
 * Failures of guarded writes (ARCHITECTURE §3). Neither is ever retried by
 * withWriteRetry: they mean the state moved, not that the transport hiccupped.
 */

/** A write fenced by `generation` found the operation taken over or finished (T7). */
export class LeaseLostError extends Error {
  constructor(readonly operationId: number) {
    super(`checkout operation ${operationId} is no longer owned by this request`);
    this.name = "LeaseLostError";
  }
}

/** A conditional write did not touch exactly the rows it must (`rowsAffected` guard). */
export class UnexpectedRowCountError extends Error {
  constructor(
    readonly what: string,
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`${what}: expected ${expected} row(s) affected, got ${actual}`);
    this.name = "UnexpectedRowCountError";
  }
}

/** Throws UnexpectedRowCountError unless exactly one row was affected. */
export function expectOneRow(result: { rowsAffected: number }, what: string): void {
  if (result.rowsAffected !== 1) throw new UnexpectedRowCountError(what, 1, result.rowsAffected);
}
