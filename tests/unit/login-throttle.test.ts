import { describe, expect, it } from "vitest";
import { LOGIN_THROTTLE, countedFailures, lockedForMs, type LoginAttempt } from "@/modules/auth/domain/login-throttle";
import { HmacAttemptKeyer } from "@/modules/auth/infrastructure/hmac-attempt-keyer";
import { clientIp } from "@/shared/auth/client-ip";

const rule = LOGIN_THROTTLE.email;
const WINDOW = rule.windowMs;
const NOW = 10_000_000;
const fail = (at: number): LoginAttempt => ({ at, success: false });
const ok = (at: number): LoginAttempt => ({ at, success: true });

describe("lockedForMs (D-034, kept by D-043)", () => {
  it("RBVA on the count: 4 failures open, 5 locked, 6 locked until the second oldest leaves", () => {
    const at = (n: number) => Array.from({ length: n }, (_, i) => NOW - 50_000 + i * 1000);
    expect(lockedForMs(at(4), NOW, rule)).toBe(0);
    expect(lockedForMs(at(5), NOW, rule)).toBe(NOW - 50_000 + WINDOW - NOW);
    expect(lockedForMs(at(6), NOW, rule)).toBe(NOW - 49_000 + WINDOW - NOW);
  });

  it("RBVA on the window: locked at 15 min − 1 ms after the oldest failure, open at 15 min and 15 min + 1 ms", () => {
    const T0 = NOW;
    const failures = [T0, T0 + 1, T0 + 2, T0 + 3, T0 + 4];
    expect(lockedForMs(failures, T0 + WINDOW - 1, rule)).toBe(1);
    expect(lockedForMs(failures, T0 + WINDOW, rule)).toBe(0);
    expect(lockedForMs(failures, T0 + WINDOW + 1, rule)).toBe(0);
  });

  it("the documented values: 5 per e-mail and 20 per IP in 15 minutes", () => {
    expect(LOGIN_THROTTLE).toEqual({
      email: { maxFailures: 5, windowMs: 900_000 },
      ip: { maxFailures: 20, windowMs: 900_000 },
    });
  });
});

describe("countedFailures (D-043)", () => {
  it("counts only failures inside the window, ascending", () => {
    const attempts = [fail(NOW - 10), fail(NOW - WINDOW), fail(NOW - WINDOW + 1), fail(NOW - 5)];
    expect(countedFailures(attempts, NOW, rule, true)).toEqual([NOW - WINDOW + 1, NOW - 10, NOW - 5]);
  });

  it("with resetOnSuccess (the e-mail) a success restarts the count; failures after it still count", () => {
    const attempts = [fail(NOW - 50), fail(NOW - 40), fail(NOW - 30), fail(NOW - 20), ok(NOW - 15), fail(NOW - 10)];
    expect(countedFailures(attempts, NOW, rule, true)).toEqual([NOW - 10]);
  });

  it("without resetOnSuccess (the IP) a success restarts nothing", () => {
    const attempts = [fail(NOW - 50), ok(NOW - 40), fail(NOW - 30)];
    expect(countedFailures(attempts, NOW, LOGIN_THROTTLE.ip, false)).toEqual([NOW - 50, NOW - 30]);
  });

  it("RBVA through both functions: 4, 5 and 6 failures since the last success", () => {
    const after = (n: number) => [ok(NOW - 100), ...Array.from({ length: n }, (_, i) => fail(NOW - 90 + i))];
    const locked = (n: number) => lockedForMs(countedFailures(after(n), NOW, rule, true), NOW, rule) > 0;
    expect([locked(4), locked(5), locked(6)]).toEqual([false, true, true]);
  });
});

describe("HmacAttemptKeyer (D-043)", () => {
  const keyer = new HmacAttemptKeyer("a".repeat(32));

  it("gives a 64-hex key that never contains the value, distinct per kind and per secret", () => {
    const key = keyer.key("ip", "203.0.113.7");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain("203");
    expect(keyer.key("email", "203.0.113.7")).not.toBe(key);
    expect(new HmacAttemptKeyer("b".repeat(32)).key("ip", "203.0.113.7")).not.toBe(key);
    expect(keyer.key("ip", "203.0.113.7")).toBe(key);
  });
});

describe("clientIp (D-043)", () => {
  const onVercel = { VERCEL: "1" };

  it("on Vercel takes the first x-forwarded-for value, trimmed and capped", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": " 198.51.100.1 , 10.0.0.1" }), onVercel)).toBe("198.51.100.1");
    expect(clientIp(new Headers({ "x-forwarded-for": "x".repeat(100) }), onVercel)).toHaveLength(64);
    expect(clientIp(new Headers(), onVercel)).toBeNull();
  });

  it("off Vercel ignores the headers, which any client could forge there", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.1", "x-real-ip": "203.0.113.1" }), {})).toBeNull();
  });
});
