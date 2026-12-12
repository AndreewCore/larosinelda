/**
 * Execution limits of checkout and void (ARCHITECTURE §4, D-010). The route
 * files export `maxDuration = 30` as a literal (Next reads it statically);
 * tests/unit/limits.test.ts keeps both in step with these constants.
 */

/** `maxDuration` of /api/sales/checkout and /api/invoices/[id]/void, in seconds. Hobby allows up to 300 s. */
export const CHECKOUT_MAX_DURATION_S = 30;

/** Extra time a lease outlives the longest possible request, so a live request is never taken over. */
export const LEASE_SAFETY_MARGIN_S = 30;

/** Lease of a PROCESSING checkout operation, compared with the database clock. */
export const LEASE_MS = 60_000;

/** Budget for everything before the checkout transaction (claim, quote, attempt, simulation). */
export const PRE_TX_BUDGET_MS = 15_000;

/** Most distinct lines in one order, to bound the transaction's duration (ARCHITECTURE §4). */
export const MAX_ORDER_LINES = 30;
