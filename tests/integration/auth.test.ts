import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessions, users } from "@/db/schema";
import { SESSION_TTL_MS } from "@/modules/auth/application/auth-service";
import type { Role } from "@/modules/auth/domain/roles";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { sessionTokens } from "@/modules/auth/infrastructure/session-tokens";
import { createAuthGuard } from "@/shared/auth/guard";
import { createContainer, type Container } from "@/shared/container";
import { InvalidCredentialsError } from "@/shared/errors";
import { handleRoute } from "@/shared/http";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// Cheap scrypt parameters: the algorithm and format are the production ones.
const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const T0 = Date.UTC(2026, 11, 11, 12);

let t: TestDatabase;
let app: Container;
let now: number;
let verify: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  t = await createTestDatabase();
  now = T0;
  verify = vi.spyOn(hasher, "verify");
  app = createContainer(t, { hasher, clock: { now: () => now } });
  await addUser("admin@rosinelda.test", "Ana Admin", "ADMIN", "clave-admin-123");
  await addUser("caja@rosinelda.test", "Carlos Caja", "CASHIER", "clave-caja-123");
  await addUser("baja@rosinelda.test", "Berta Baja", "CASHIER", "clave-baja-123", false);
});
afterEach(() => {
  verify.mockRestore();
  t.close();
});

async function addUser(email: string, name: string, role: Role, password: string, active = true) {
  await t.db.insert(users).values({ email, name, role, active, passwordHash: await hasher.hash(password) });
}

async function storedSessions() {
  return t.db.select().from(sessions);
}

describe("login", () => {
  it("opens a session: opaque token to the client, only its hash in the database", async () => {
    const result = await app.auth.login({ email: "admin@rosinelda.test", password: "clave-admin-123" });
    expect(result.user).toEqual({ id: expect.any(Number), email: "admin@rosinelda.test", name: "Ana Admin", role: "ADMIN", mustChangePassword: false });
    expect(result.user).not.toHaveProperty("passwordHash");
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.expiresAt).toBe(T0 + SESSION_TTL_MS);

    const [row] = await storedSessions();
    expect(row.tokenHash).toBe(sessionTokens.hash(result.token));
    expect(row.tokenHash).not.toContain(result.token);
    expect(row).toMatchObject({ userId: result.user.id, expiresAt: T0 + SESSION_TTL_MS });
  });

  it("does not reveal which accounts exist: unknown, inactive and wrong password fail identically and all pay one scrypt check", async () => {
    const attempts = [
      { email: "nadie@rosinelda.test", password: "lo-que-sea-123" },
      { email: "baja@rosinelda.test", password: "clave-baja-123" }, // right password, inactive account
      { email: "caja@rosinelda.test", password: "clave-equivocada" },
    ];
    const failures = [];
    for (const attempt of attempts) {
      verify.mockClear();
      const error = await app.auth.login(attempt).catch((e: unknown) => e);
      expect(verify).toHaveBeenCalledTimes(1);
      failures.push(error);
    }
    for (const error of failures) {
      expect(error).toBeInstanceOf(InvalidCredentialsError);
      expect(error).toMatchObject({ code: "INVALID_CREDENTIALS", message: (failures[0] as Error).message });
    }
    expect(await storedSessions()).toHaveLength(0);
  });
});

describe("sessions", () => {
  async function loginAs(email: string, password: string) {
    return (await app.auth.login({ email, password })).token;
  }

  it("resolves a valid token to its user", async () => {
    const token = await loginAs("caja@rosinelda.test", "clave-caja-123");
    expect(await app.auth.resolveSession(token)).toMatchObject({ email: "caja@rosinelda.test", role: "CASHIER" });
  });

  it("logout deletes the session in the database, so a surviving copy of the cookie is dead", async () => {
    const token = await loginAs("caja@rosinelda.test", "clave-caja-123");
    await app.auth.logout(token);
    expect(await storedSessions()).toHaveLength(0);
    expect(await app.auth.resolveSession(token)).toBeNull();
    await expect(app.auth.logout(token)).resolves.toBeUndefined(); // idempotent
  });

  it("an expired session is rejected and removed", async () => {
    const token = await loginAs("caja@rosinelda.test", "clave-caja-123");
    now = T0 + SESSION_TTL_MS - 1;
    expect(await app.auth.resolveSession(token)).not.toBeNull();
    now = T0 + SESSION_TTL_MS;
    expect(await app.auth.resolveSession(token)).toBeNull();
    expect(await storedSessions()).toHaveLength(0);
  });

  it("a tampered or malformed token resolves to no user", async () => {
    const token = await loginAs("admin@rosinelda.test", "clave-admin-123");
    const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    for (const bad of [flipped, token.slice(1), `${token}x`, "", "../../etc/passwd", undefined]) {
      expect(await app.auth.resolveSession(bad)).toBeNull();
    }
    expect(await storedSessions()).toHaveLength(1); // the genuine session is untouched
  });

  it("deactivating a user invalidates their open sessions", async () => {
    const token = await loginAs("caja@rosinelda.test", "clave-caja-123");
    await t.db.update(users).set({ active: false }).where(eq(users.email, "caja@rosinelda.test"));
    expect(await app.auth.resolveSession(token)).toBeNull();
  });
});

describe("route authorisation (guard + handleRoute, as every Route Handler uses them)", () => {
  /** A Route Handler as phase-2 admin routes will be written, with the token injected instead of read from cookies. */
  function adminRoute(token: string | undefined) {
    const guard = createAuthGuard(async () => token, (tk) => app.auth.resolveSession(tk));
    return handleRoute(async () => {
      const user = await guard.requireRole(["ADMIN"]);
      return Response.json({ ok: true, user: user.email });
    });
  }
  const get = (handler: ReturnType<typeof adminRoute>) => handler(new Request("http://localhost/api/admin/x"), {});

  it("401 without a session", async () => {
    const res = await get(adminRoute(undefined));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "UNAUTHENTICATED", message: expect.any(String) } });
  });

  it("401 with a tampered token", async () => {
    const { token } = await app.auth.login({ email: "admin@rosinelda.test", password: "clave-admin-123" });
    expect((await get(adminRoute(token.replace(/^./, (c) => (c === "a" ? "b" : "a"))))).status).toBe(401);
  });

  it("403 for a cashier on an admin route", async () => {
    const { token } = await app.auth.login({ email: "caja@rosinelda.test", password: "clave-caja-123" });
    const res = await get(adminRoute(token));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
  });

  it("200 for an admin", async () => {
    const { token } = await app.auth.login({ email: "admin@rosinelda.test", password: "clave-admin-123" });
    const res = await get(adminRoute(token));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user: "admin@rosinelda.test" });
  });
});
