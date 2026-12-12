/**
 * Lease of a PROCESSING checkout operation (T8). Pure. The SQL takeover uses
 * the same rule (`lease_expires_at_ms < now`, drizzle-checkout-store.ts).
 */

/**
 * Whether a lease has expired at `nowMs`. The expiry instant itself still
 * belongs to the owner: only from the next millisecond can another request
 * take the operation over.
 */
export function isLeaseExpired(leaseExpiresAtMs: number, nowMs: number): boolean {
  return leaseExpiresAtMs < nowMs;
}
