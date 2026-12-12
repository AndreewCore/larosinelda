/** One rate-limit rule: at most `maxFailures` failed logins per `windowMs` (D-034). */
export type ThrottleRule = { readonly maxFailures: number; readonly windowMs: number };

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/**
 * Limits of D-034. Per e-mail: 5 failures in 15 minutes, the usual guess
 * budget against one account. Per IP: 20, because the staff and the jury may
 * share one network (NAT) and five typos among them must not lock everyone out.
 */
export const LOGIN_THROTTLE = {
  email: { maxFailures: 5, windowMs: FIFTEEN_MINUTES_MS },
  ip: { maxFailures: 20, windowMs: FIFTEEN_MINUTES_MS },
} as const satisfies Record<string, ThrottleRule>;

/** Lower bound of the window: a failure counts while `failedAt > windowStart(now, rule)`. */
export function windowStart(now: number, rule: ThrottleRule): number {
  return now - rule.windowMs;
}

/**
 * Milliseconds until the bucket accepts another attempt, or 0 if it already
 * does. `failures` are the timestamps inside the window, ascending. The bucket
 * reopens when enough of the oldest ones leave the window to drop below the limit.
 */
export function lockedForMs(failures: readonly number[], now: number, rule: ThrottleRule): number {
  const inWindow = failures.filter((at) => at > windowStart(now, rule));
  if (inWindow.length < rule.maxFailures) return 0;
  const releasing = inWindow[inWindow.length - rule.maxFailures];
  return releasing + rule.windowMs - now;
}
