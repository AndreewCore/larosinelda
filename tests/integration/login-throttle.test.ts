import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loginAttempts, loginFailures, users } from "@/db/schema";
import { LOGIN_THROTTLE } from "@/modules/auth/domain/login-throttle";
import type { Role } from "@/modules/auth/domain/roles";
import { HmacAttemptKeyer } from "@/modules/auth/infrastructure/hmac-attempt-keyer";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createContainer, type Container } from "@/shared/container";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// Login rate limit (D-034, reworked by D-043) through the real
// POST /api/auth/login, on a migrated libSQL file with the clock injected.
// Only the container and the cookie jar (no request scope outside Next) are
// replaced; VERCEL=1 so the route trusts x-forwarded-for as it does on Vercel.
const state = vi.hoisted(() => ({ app: null as Container | null }));
vi.mock("@/shared/container", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/container")>()),
  getContainer: () => state.app!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: () => undefined }) }));

const loginRoute = await import("@/app/api/auth/login/route");

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const keyer = new HmacAttemptKeyer("secreto-de-prueba-de-32-caracteres!!");
const T0 = Date.UTC(2026, 11, 13, 15);
const WINDOW = LOGIN_THROTTLE.email.windowMs;
const ADMIN = { email: "admin@rosinelda.test", password: "clave-admin-123" };
const GENERIC = { status: 401, code: "INVALID_CREDENTIALS", message: "Correo o contraseña incorrectos." };

let t: TestDatabase;
let now: number;

beforeEach(async () => {
  vi.stubEnv("VERCEL", "1");
  t = await createTestDatabase();
  now = T0;
  state.app = createContainer(t, { hasher, keyer, clock: { now: () => now } });
  await addUser(ADMIN.email, "ADMIN", ADMIN.password);
  await addUser("cajero@rosinelda.test", "CASHIER", "clave-caja-123");
});
afterEach(() => {
  vi.unstubAllEnvs();
  t.close();
});

async function addUser(email: string, role: Role, password: string) {
  await t.db.insert(users).values({ email, name: email, role, passwordHash: await hasher.hash(password) });
}

/** POSTs credentials as a browser on `ip` would (null: no header); returns status, headers of interest and error. */
async function post(email: string, password: string, ip: string | null = "203.0.113.7") {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (ip) headers["x-forwarded-for"] = `${ip}, 10.0.0.1`;
  const res = await loginRoute.POST(
    new Request("http://localhost/api/auth/login", { method: "POST", headers, body: JSON.stringify({ email, password }) }),
    undefined,
  );
  const body = (await res.json()) as { error?: { code: string; message: string } };
  return { status: res.status, retryAfter: res.headers.get("retry-after"), code: body.error?.code, message: body.error?.message };
}

/** `n` wrong-password attempts against `email`, each one second apart. */
async function fail(n: number, email = ADMIN.email, ip?: string | null) {
  const results = [];
  for (let i = 0; i < n; i++) {
    results.push(await post(email, "no-es-la-clave", ip));
    now += 1000;
  }
  return results;
}

describe("RBVA: 5 failures per e-mail in 15 minutes", () => {
  it("failures 4 and 5 are the usual 401; the 6th attempt is locked with exactly the same response", async () => {
    const first5 = await fail(5);
    expect(first5.every((r) => r.status === 401 && r.code === GENERIC.code && r.message === GENERIC.message)).toBe(true);

    const sixth = await post(ADMIN.email, "no-es-la-clave");
    expect(sixth).toEqual({ ...GENERIC, retryAfter: null });
  });

  it("while locked even the right password gets the generic 401, after one scrypt check that is not against the real hash", async () => {
    await fail(5);
    const [admin] = await t.db.select().from(users).limit(1);
    const verify = vi.spyOn(hasher, "verify");
    expect(await post(ADMIN.email, ADMIN.password)).toMatchObject(GENERIC);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.calls[0][1]).not.toBe(admin.passwordHash);
    verify.mockRestore();
  });

  it("RBVA on time: locked at 15 min − 1 ms after the first failure, open at 15 min and at 15 min + 1 ms", async () => {
    await fail(5); // at T0 … T0 + 4 s
    await post(ADMIN.email, "no-es-la-clave"); // locked, not recorded
    now = T0 + WINDOW - 1;
    expect(await post(ADMIN.email, ADMIN.password)).toMatchObject(GENERIC);
    now = T0 + WINDOW;
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(200);
  });

  it("…and at 15 min + 1 ms (separate run, so the success at 15 min does not reset the count first)", async () => {
    await fail(5);
    now = T0 + WINDOW + 1;
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(200);
  });

  it("4 failures then the right password logs in and restarts the e-mail's count; 5 more lock it again", async () => {
    await fail(4);
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(200);
    expect((await fail(5)).every((r) => r.status === 401)).toBe(true);
    expect(await post(ADMIN.email, ADMIN.password)).toMatchObject(GENERIC);
  });

  it("the limit is per e-mail: another account on another IP is not affected", async () => {
    await fail(5);
    expect((await post("cajero@rosinelda.test", "clave-caja-123", "198.51.100.9")).status).toBe(200);
  });

  it("unknown e-mails are limited the same way and answered the same way", async () => {
    const results = await fail(6, "nadie@rosinelda.test");
    expect(results.every((r) => r.status === 401 && r.message === GENERIC.message)).toBe(true);
    expect(await t.db.select().from(loginAttempts)).toHaveLength(10); // 5 recorded × (e-mail + IP); the 6th was locked
  });
});

describe("RBVA: 20 failures per IP in 15 minutes", () => {
  it("failure 20 from one IP is a 401; then even a fresh account with the right password is locked there, not elsewhere", async () => {
    const ip = "192.0.2.44";
    for (let i = 0; i < 20; i++) await fail(1, `persona${i % 5}@rosinelda.test`, ip); // 4 per e-mail: none reaches its own limit
    expect(await post("cajero@rosinelda.test", "clave-caja-123", ip)).toMatchObject(GENERIC);
    expect((await post("cajero@rosinelda.test", "clave-caja-123", "192.0.2.45")).status).toBe(200);
  });

  it("19 failures leave the IP open", async () => {
    const ip = "192.0.2.46";
    for (let i = 0; i < 19; i++) await fail(1, `persona${i % 5}@rosinelda.test`, ip);
    expect((await post("cajero@rosinelda.test", "clave-caja-123", ip)).status).toBe(200);
  });

  it("a successful login does not erase the IP's failures, nor those of another IP", async () => {
    const ip = "192.0.2.50";
    for (let i = 0; i < 19; i++) await fail(1, `persona${i % 4}@rosinelda.test`, ip);
    await fail(3, ADMIN.email, "192.0.2.99"); // failures on the admin from another IP
    expect((await post(ADMIN.email, ADMIN.password, ip)).status).toBe(200);
    const otherIpRows = await t.db.select().from(loginAttempts);
    expect(otherIpRows.filter((r) => r.keyKind === "ip" && r.key === keyer.key("ip", "192.0.2.99") && !r.success)).toHaveLength(3);
    await fail(1, "otra@rosinelda.test", ip); // 20th failure on this IP
    expect(await post(ADMIN.email, ADMIN.password, ip)).toMatchObject(GENERIC);
  });
});

describe("storage (R7)", () => {
  it("stores only HMAC keys under the server secret, never the e-mail, the IP or their plain SHA-256", async () => {
    await fail(2, ADMIN.email, "203.0.113.99");
    const rows = await t.db.select().from(loginAttempts);
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => `${r.keyKind}:${r.key}`))).toEqual(
      new Set([`email:${keyer.key("email", ADMIN.email)}`, `ip:${keyer.key("ip", "203.0.113.99")}`]),
    );
    const plainSha = createHash("sha256").update("ip:203.0.113.99").digest("hex");
    for (const row of rows) {
      expect(row.key).not.toContain("rosinelda");
      expect(row.key).not.toContain("203.0.113");
      expect(row.key).not.toBe(plainSha);
      expect(row.success).toBe(false);
    }
    expect(await t.db.select().from(loginFailures)).toHaveLength(0); // the obsolete table is no longer written
  });

  it("purges attempts older than the window on write", async () => {
    await fail(2, ADMIN.email, "203.0.113.99");
    now += WINDOW + 10_000;
    await fail(1, "otra@rosinelda.test", "203.0.113.100");
    expect(await t.db.select().from(loginAttempts)).toHaveLength(2);
  });

  it("records a success under both keys", async () => {
    expect((await post(ADMIN.email, ADMIN.password)).status).toBe(200);
    const rows = await t.db.select().from(loginAttempts);
    expect(rows.map((r) => [r.keyKind, r.success]).sort()).toEqual([["email", true], ["ip", true]]);
  });

  it("without an IP header, or off Vercel, only the e-mail limit applies", async () => {
    expect((await post(ADMIN.email, "mal", null)).status).toBe(401);
    vi.stubEnv("VERCEL", "");
    expect((await post(ADMIN.email, "mal", "198.51.100.1")).status).toBe(401);
    const rows = await t.db.select().from(loginAttempts);
    expect(rows.map((r) => r.keyKind)).toEqual(["email", "email"]);
  });
});
