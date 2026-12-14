/** One rate-limit rule: at most `maxFailures` failed logins per `windowMs` (D-034, D-043). */
export type ThrottleRule = { readonly maxFailures: number; readonly windowMs: number };

/** A recorded login attempt against one key (e-mail or IP). */
export type LoginAttempt = { readonly at: number; readonly success: boolean };

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/**
 * Limits of D-034, kept by D-043. Per e-mail: 5 failures in 15 minutes, the
 * usual guess budget against one account. Per IP: 20, because the staff and
 * the jury may share one network (NAT) and five typos among them must not lock
 * everyone out. A lock lasts until the failures that caused it leave the
 * window, so 15 minutes after the oldest one.
 */
export const LOGIN_THROTTLE = {
  email: { maxFailures: 5, windowMs: FIFTEEN_MINUTES_MS },
  ip: { maxFailures: 20, windowMs: FIFTEEN_MINUTES_MS },
} as const satisfies Record<string, ThrottleRule>;

/** Lower bound of the window: an attempt counts while `at > windowStart(now, rule)`. */
export function windowStart(now: number, rule: ThrottleRule): number {
  return now - rule.windowMs;
}

/**
 * Failure timestamps that count against a key, ascending. Only failures in
 * the window count. With `resetOnSuccess` (the e-mail key) a successful login
 * restarts the count: the account's owner got in. The IP key never resets, so
 * one valid account cannot clear an address that is guessing others.
 */
export function countedFailures(
  attempts: readonly LoginAttempt[],
  now: number,
  rule: ThrottleRule,
  resetOnSuccess: boolean,
): number[] {
  const inWindow = attempts.filter((attempt) => attempt.at > windowStart(now, rule)).toSorted((a, b) => a.at - b.at);
  const lastSuccess = resetOnSuccess ? inWindow.findLastIndex((attempt) => attempt.success) : -1;
  return inWindow.slice(lastSuccess + 1).filter((attempt) => !attempt.success).map((attempt) => attempt.at);
}

/**
 * Milliseconds until the key accepts another attempt, or 0 if it already
 * does. `failures` are the counted timestamps, ascending. The key reopens
 * when enough of the oldest ones leave the window to drop below the limit.
 */
export function lockedForMs(failures: readonly number[], now: number, rule: ThrottleRule): number {
  const inWindow = failures.filter((at) => at > windowStart(now, rule));
  if (inWindow.length < rule.maxFailures) return 0;
  const releasing = inWindow[inWindow.length - rule.maxFailures];
  return releasing + rule.windowMs - now;
}
