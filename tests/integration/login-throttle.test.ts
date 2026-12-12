import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loginFailures, users } from "@/db/schema";
import { throttleBucket } from "@/modules/auth/application/auth-service";
import { LOGIN_THROTTLE } from "@/modules/auth/domain/login-throttle";
import type { Role } from "@/modules/auth/domain/roles";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createContainer, type Container } from "@/shared/container";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// Login rate limit (D-034) through the real POST /api/auth/login, on a migrated
// libSQL file with the clock injected. Only the container and the cookie jar
// (no request scope outside Next) are replaced.
const state = vi.hoisted(() => ({ app: null as Container | null }));
vi.mock("@/shared/container", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/container")>()),
  getContainer: () => state.app!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined }) }));

const loginRoute = await import("@/app/api/auth/login/route");

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const T0 = Date.UTC(2026, 11, 12, 15);
const WINDOW = LOGIN_THROTTLE.email.windowMs;
const ADMIN = { email: "admin@rosinelda.test", password: "clave-admin-123" };

let t: TestDatabase;
let now: number;

beforeEach(async () => {
  t = await createTestDatabase();
  now = T0;
  state.app = createContainer(t, { hasher, clock: { now: () => now } });
  await addUser(ADMIN.email, "ADMIN", ADMIN.password);
  await addUser("cajero@rosinelda.test", "CASHIER", "clave-caja-123");
});
afterEach(() => t.close());

async function addUser(email: string, role: Role, password: string) {
  await t.db.insert(users).values({ email, name: email, role, passwordHash: await hasher.hash(password) });
}

/** POSTs credentials as a browser on `ip` would; returns status, Retry-After and error code. */
async function post(email: string, password: string, ip = "203.0.113.7") {
  const res = await loginRoute.POST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ email, password }),
    }),
    undefined,
  );
  const body = (await res.json()) as { error?: { code: string; message: string } };
  return { status: res.status, retryAfter: res.headers.get("retry-after"), code: body.error?.code, message: body.error?.message };
}

/** `n` wrong-password attempts against `email`, each one second apart. */
async function fail(n: number, email = ADMIN.email, ip?: string) {
  const results = [];
  for (let i = 0; i < n; i++) {
    results.push(await post(email, "no-es-la-clave", ip));
    now += 1000;
  }
  return results;
}

describe("RBVA: 5 failures per e-mail in 15 minutes", () => {
  it("attempt 5 is still a 401; attempt 6 is a 429 with Retry-After and a clear message", async () => {
    const first5 = await fail(5);
    expect(first5.map((r) => r.status)).toEqual([401, 401, 401, 401, 401]);
    expect(first5[4].code).toBe("INVALID_CREDENTIALS");

    const sixth = await post(ADMIN.email, "no-es-la-clave");
    expect(sixth).toMatchObject({ status: 429, code: "TOO_MANY_LOGIN_ATTEMPTS" });
    expect(sixth.message).toBe("Demasiados intentos fallidos. Por seguridad, espera 15 minutos e intenta de nuevo.");
    // First failure at T0, now T0 + 5 s: it leaves the window at T0 + 15 min.
    expect(Number(sixth.retryAfter)).toBe((WINDOW - 5000) / 1000);
  });

  it("while locked, even the right password gets 429 and the password is not checked", async () => {
    await fail(5);
    const verify = vi.spyOn(hasher, "verify");
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(429);
    expect(verify).not.toHaveBeenCalled();
    verify.mockRestore();
  });

  it("the lock does not add failures: it opens exactly when the oldest failure leaves the window", async () => {
    await fail(5); // at T0 … T0 + 4 s
    await post(ADMIN.email, "no-es-la-clave"); // 429, not recorded
    now = T0 + WINDOW - 1;
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(429);
    now = T0 + WINDOW;
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(200);
  });

  it("4 failures then the right password logs in and resets the e-mail's counter", async () => {
    await fail(4);
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(200);
    expect((await fail(5)).every((r) => r.status === 401)).toBe(true);
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(429);
  });

  it("the limit is per e-mail: another account on another IP is not affected", async () => {
    await fail(5);
    expect((await post("cajero@rosinelda.test", "clave-caja-123", "198.51.100.9")).status).toBe(200);
  });

  it("unknown e-mails are limited the same way, so a 429 does not reveal whether an account exists", async () => {
    const results = await fail(6, "nadie@rosinelda.test");
    expect(results.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 429]);
  });
});

describe("RBVA: 20 failures per IP in 15 minutes", () => {
  it("attempt 20 from one IP is a 401; attempt 21 is a 429 even for an account with no failures", async () => {
    const ip = "192.0.2.44";
    const results = [];
    for (let i = 0; i < 20; i++) results.push(...(await fail(1, `persona${i % 5}@rosinelda.test`, ip)));
    // 4 failures per e-mail: no e-mail reaches its own limit.
    expect(results.every((r) => r.status === 401)).toBe(true);
    expect(await post("cajero@rosinelda.test", "clave-caja-123", ip)).toMatchObject({ status: 429, code: "TOO_MANY_LOGIN_ATTEMPTS" });
    expect((await post("cajero@rosinelda.test", "clave-caja-123", "192.0.2.45")).status).toBe(200);
  });

  it("a successful login does not reset the IP's counter", async () => {
    const ip = "192.0.2.50";
    for (let i = 0; i < 19; i++) await fail(1, `persona${i % 4}@rosinelda.test`, ip);
    expect((await post(ADMIN.email, ADMIN.password, ip)).status).toBe(200);
    await fail(1, "otra@rosinelda.test", ip); // 20th failure: 401
    expect((await post(ADMIN.email, ADMIN.password, ip)).status).toBe(429);
  });
});

describe("storage", () => {
  it("stores only digests, never the e-mail or the IP, and prunes rows outside the window", async () => {
    await fail(2, ADMIN.email, "203.0.113.99");
    const rows = await t.db.select().from(loginFailures);
    expect(rows).toHaveLength(4);
    const buckets = new Set(rows.map((r) => r.bucket));
    expect(buckets).toEqual(new Set([throttleBucket("email", ADMIN.email), throttleBucket("ip", "203.0.113.99")]));
    for (const row of rows) expect(row.bucket).not.toContain("rosinelda");

    now += WINDOW + 10_000;
    await fail(1, "otra@rosinelda.test", "203.0.113.100");
    expect(await t.db.select().from(loginFailures)).toHaveLength(2);
  });

  it("without an IP header only the e-mail limit applies", async () => {
    const res = await loginRoute.POST(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: ADMIN.email, password: "mal" }),
      }),
      undefined,
    );
    expect(res.status).toBe(401);
    expect(await t.db.select().from(loginFailures)).toHaveLength(1);
  });
});
