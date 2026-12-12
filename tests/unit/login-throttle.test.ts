import { describe, expect, it } from "vitest";
import { LOGIN_THROTTLE, lockedForMs } from "@/modules/auth/domain/login-throttle";
import { clientIp } from "@/shared/auth/client-ip";
import { TooManyLoginAttemptsError } from "@/shared/errors";
import { errorResponse } from "@/shared/http";

const rule = LOGIN_THROTTLE.email;
const NOW = 10_000_000;

describe("lockedForMs (D-034)", () => {
  it("RBVA on the count: 4 failures open, 5 locked, 6 locked until the second oldest leaves", () => {
    const at = (n: number) => Array.from({ length: n }, (_, i) => NOW - 50_000 + i * 1000);
    expect(lockedForMs(at(4), NOW, rule)).toBe(0);
    expect(lockedForMs(at(5), NOW, rule)).toBe(NOW - 50_000 + rule.windowMs - NOW);
    expect(lockedForMs(at(6), NOW, rule)).toBe(NOW - 49_000 + rule.windowMs - NOW);
  });

  it("RBVA on the window edge: a failure exactly windowMs old no longer counts", () => {
    const failures = [NOW - rule.windowMs, NOW - 3, NOW - 2, NOW - 1, NOW];
    expect(lockedForMs(failures, NOW, rule)).toBe(0);
    expect(lockedForMs([NOW - rule.windowMs + 1, ...failures.slice(1)], NOW, rule)).toBe(1);
  });

  it("the documented values: 5 per e-mail and 20 per IP in 15 minutes", () => {
    expect(LOGIN_THROTTLE).toEqual({
      email: { maxFailures: 5, windowMs: 900_000 },
      ip: { maxFailures: 20, windowMs: 900_000 },
    });
  });
});

describe("429 response", () => {
  it("maps to 429 with Retry-After and the wait in minutes, rounded up", async () => {
    const res = errorResponse(new TooManyLoginAttemptsError(61));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("61");
    expect(((await res.json()) as { error: { message: string } }).error.message).toContain("espera 2 minutos");
    expect(new TooManyLoginAttemptsError(30).message).toContain("espera 1 minuto e");
  });
});

describe("clientIp", () => {
  it("prefers x-real-ip, then the first x-forwarded-for entry, else null", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.1", "x-forwarded-for": "198.51.100.1" }))).toBe("203.0.113.1");
    expect(clientIp(new Headers({ "x-forwarded-for": " 198.51.100.1 , 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers())).toBeNull();
  });
});
