/**
 * Explicit state machines (ARCHITECTURE §2, DATA_MODEL). Each transition the
 * code performs is checked here and mirrored by a `WHERE status = …` guard in
 * SQL, so the database refuses what the table forbids even under races.
 */

export const OPERATION_TRANSITIONS = {
  PROCESSING: ["COMPLETED", "REJECTED", "FAILED"],
  COMPLETED: [],
  REJECTED: [],
  FAILED: [],
} as const satisfies Record<string, readonly string[]>;

export const ATTEMPT_TRANSITIONS = {
  PENDING: ["APPROVED", "REJECTED", "CHECKOUT_FAILED"],
  APPROVED: [],
  REJECTED: [],
  CHECKOUT_FAILED: [],
} as const satisfies Record<string, readonly string[]>;

/** A sale is only ever voided, never reopened (ARCHITECTURE §10). */
export const SALE_TRANSITIONS = {
  COMPLETED: ["VOIDED"],
  VOIDED: [],
} as const satisfies Record<string, readonly string[]>;

/** An invoice is voided once; its number is never freed or reused (M4). */
export const INVOICE_TRANSITIONS = {
  ISSUED: ["VOIDED"],
  VOIDED: [],
} as const satisfies Record<string, readonly string[]>;

export type OperationState = keyof typeof OPERATION_TRANSITIONS;
export type AttemptStatus = keyof typeof ATTEMPT_TRANSITIONS;
export type SaleStatus = keyof typeof SALE_TRANSITIONS;
export type InvoiceStatus = keyof typeof INVOICE_TRANSITIONS;

export class InvalidTransitionError extends Error {
  constructor(entity: string, from: string, to: string) {
    super(`${entity}: ${from} → ${to} is not allowed`);
    this.name = "InvalidTransitionError";
  }
}

/** Throws unless `to` is a legal next state of `from` in `table`. */
export function assertTransition<T extends Record<string, readonly string[]>>(entity: string, table: T, from: keyof T & string, to: string): void {
  if (!table[from].includes(to)) throw new InvalidTransitionError(entity, from, to);
}

/** Terminal operation states, whose stored result is replayed as is. */
export function isTerminal(state: OperationState): boolean {
  return OPERATION_TRANSITIONS[state].length === 0;
}
