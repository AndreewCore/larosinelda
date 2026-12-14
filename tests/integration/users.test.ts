import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessions, settings, users } from "@/db/schema";
import type { Role } from "@/modules/auth/domain/roles";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createContainer, type Container } from "@/shared/container";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// User management and own password (D-043) through the real route.ts modules
// on a migrated libSQL file. Only the DAL's token source (no Next request
// scope here) and the container are replaced, as in catalog.test.ts.
const state = vi.hoisted(() => ({ app: null as Container | null, token: undefined as string | undefined }));
vi.mock("@/shared/container", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/container")>()),
  getContainer: () => state.app!,
}));
vi.mock("@/shared/auth/dal", async () => {
  const { createAuthGuard } = await import("@/shared/auth/guard");
  return {
    ...createAuthGuard(async () => state.token, (token) => state.app!.auth.resolveSession(token)),
    readSessionToken: async () => state.token,
  };
});

const usersRoute = await import("@/app/api/users/route");
const userRoute = await import("@/app/api/users/[id]/route");
const resetRoute = await import("@/app/api/users/[id]/password-reset/route");
const passwordRoute = await import("@/app/api/account/password/route");
const sessionRoute = await import("@/app/api/auth/session/route");
const settingsRoute = await import("@/app/api/settings/route");

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const T0 = Date.UTC(2026, 11, 13, 16);
let temporaries: string[];

let t: TestDatabase;
let ids: { admin: number; admin2: number; cashier: number };

beforeEach(async () => {
  t = await createTestDatabase();
  temporaries = ["Temporal2345abcd", "Temporal6789wxyz", "TemporalABCDmnpq"];
  let next = 0;
  state.app = createContainer(t, { hasher, clock: { now: () => T0 } }, { usersHooks: { temporaryPassword: () => temporaries[next++ % temporaries.length] } });
  ids = {
    admin: await addUser("admin@rosinelda.test", "Ana Admin", "ADMIN", "clave-admin-123"),
    admin2: await addUser("admin2@rosinelda.test", "Beto Admin", "ADMIN", "clave-admin2-123"),
    cashier: await addUser("cajero@rosinelda.test", "Carla Caja", "CASHIER", "clave-caja-123"),
  };
  await t.db.insert(settings).values({ id: 1 }); // so GET /api/settings answers 200 to any signed-in user
  state.token = await login("admin@rosinelda.test", "clave-admin-123");
});
afterEach(() => t.close());

async function addUser(email: string, name: string, role: Role, password: string): Promise<number> {
  const [row] = await t.db.insert(users).values({ email, name, role, passwordHash: await hasher.hash(password) }).returning({ id: users.id });
  return row.id;
}

const login = (email: string, password: string) => state.app!.auth.login({ email, password }).then((r) => r.token);

/** Calls a route as the holder of `token` (default: the current one). */
async function call(
  handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>,
  method: string,
  options: { id?: number; json?: unknown; token?: string } = {},
) {
  const previous = state.token;
  if (options.token !== undefined) state.token = options.token;
  try {
    const res = await handler(
      new Request("http://localhost/api/x", {
        method,
        headers: options.json === undefined ? undefined : { "content-type": "application/json" },
        body: options.json === undefined ? undefined : JSON.stringify(options.json),
      }),
      { params: Promise.resolve({ id: String(options.id ?? 0) }) },
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> & { error?: { code: string } }, headers: res.headers };
  } finally {
    state.token = previous;
  }
}

const sessionsOf = async (userId: number) => (await t.db.select().from(sessions).where(eq(sessions.userId, userId))).length;
const row = async (id: number) => (await t.db.select().from(users).where(eq(users.id, id)))[0];

describe("create (D-043)", () => {
  it("generates a temporary password, shows it once (no-store), stores only its scrypt hash and flags the change", async () => {
    const res = await call(usersRoute.POST, "POST", { json: { name: "Diego Nuevo", email: "Diego@Rosinelda.test", role: "CASHIER" } });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.body.temporaryPassword).toBe("Temporal2345abcd");
    expect(res.body.user).toMatchObject({ email: "diego@rosinelda.test", role: "CASHIER", active: true, mustChangePassword: true });
    expect(res.body.user).not.toHaveProperty("passwordHash");

    const stored = await t.db.select().from(users).where(eq(users.email, "diego@rosinelda.test"));
    expect(stored[0].passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(stored)).not.toContain("Temporal2345abcd");
    expect(await hasher.verify("Temporal2345abcd", stored[0].passwordHash)).toBe(true);

    // Later responses never carry it.
    const list = await call(usersRoute.GET, "GET");
    expect(JSON.stringify(list.body)).not.toContain("Temporal2345abcd");
    expect(JSON.stringify(list.body)).not.toContain("scrypt");
  });

  it("a taken e-mail is a 409 and writes nothing", async () => {
    const res = await call(usersRoute.POST, "POST", { json: { name: "Otra", email: "cajero@rosinelda.test", role: "CASHIER" } });
    expect(res).toMatchObject({ status: 409, body: { error: { code: "EMAIL_TAKEN" } } });
    expect(await t.db.select().from(users)).toHaveLength(3);
  });

  it("Zod at the edge: unknown fields, a client-sent password or a bad role are 422", async () => {
    for (const json of [
      { name: "X", email: "x@rosinelda.test", role: "CASHIER", password: "elegida-por-mi" },
      { name: "X", email: "x@rosinelda.test", role: "ROOT" },
      { name: "", email: "x@rosinelda.test", role: "CASHIER" },
    ]) {
      expect((await call(usersRoute.POST, "POST", { json })).status).toBe(422);
    }
  });
});

describe("first login with a temporary password (D-043)", () => {
  it("the user must change it: the API refuses everything else until then, and the new one cannot be the temporary one", async () => {
    const created = await call(usersRoute.POST, "POST", { json: { name: "Diego", email: "diego@rosinelda.test", role: "CASHIER" } });
    const temporary = created.body.temporaryPassword as string;
    const token = await login("diego@rosinelda.test", temporary);
    const otherSession = await login("diego@rosinelda.test", temporary);

    expect((await call(sessionRoute.GET, "GET", { token })).body).toMatchObject({ user: { mustChangePassword: true } });
    expect(await call(settingsRoute.GET, "GET", { token })).toMatchObject({ status: 403, body: { error: { code: "PASSWORD_CHANGE_REQUIRED" } } });

    const same = await call(passwordRoute.PUT, "PUT", { token, json: { newPassword: temporary, confirmPassword: temporary } });
    expect(same.status).toBe(422);
    expect(JSON.stringify(same.body)).toMatch(/distinta/);

    const ok = await call(passwordRoute.PUT, "PUT", { token, json: { newPassword: "helado de mora 2026", confirmPassword: "helado de mora 2026" } });
    expect(ok).toMatchObject({ status: 200, body: { redirectTo: "/pos" } });
    expect((await row(Number((created.body.user as { id: number }).id))).mustChangePassword).toBe(false);
    expect((await call(settingsRoute.GET, "GET", { token })).status).toBe(200);
    // This session stays; the other one is closed.
    expect(await state.app!.auth.resolveSession(otherSession)).toBeNull();
    await expect(login("diego@rosinelda.test", temporary)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });
});

describe("«Mi cuenta» (D-043)", () => {
  it("asks for the current password, applies the length rules and closes the other sessions", async () => {
    const other = await login("cajero@rosinelda.test", "clave-caja-123");
    const token = await login("cajero@rosinelda.test", "clave-caja-123");
    const put = (json: unknown) => call(passwordRoute.PUT, "PUT", { token, json });

    expect((await put({ newPassword: "una-clave-nueva", confirmPassword: "una-clave-nueva" })).status).toBe(422);
    expect((await put({ currentPassword: "no-es", newPassword: "una-clave-nueva", confirmPassword: "una-clave-nueva" })).body).toMatchObject({
      error: { issues: [{ path: "currentPassword" }] },
    });
    expect((await put({ currentPassword: "clave-caja-123", newPassword: "a".repeat(9), confirmPassword: "a".repeat(9) })).status).toBe(422);
    expect((await put({ currentPassword: "clave-caja-123", newPassword: "a".repeat(129), confirmPassword: "a".repeat(129) })).status).toBe(422);
    expect((await put({ currentPassword: "clave-caja-123", newPassword: "a".repeat(10), confirmPassword: "a".repeat(10) })).status).toBe(200);

    expect(await state.app!.auth.resolveSession(token)).not.toBeNull();
    expect(await state.app!.auth.resolveSession(other)).toBeNull();
    expect(await sessionsOf(ids.cashier)).toBe(1);
  });
});

describe("edit, deactivate and reactivate (D-043)", () => {
  it("edits name and role; the e-mail cannot be edited", async () => {
    const res = await call(userRoute.PATCH, "PATCH", { id: ids.cashier, json: { name: "Carla Pérez", role: "ADMIN" } });
    expect(res).toMatchObject({ status: 200, body: { user: { name: "Carla Pérez", role: "ADMIN", email: "cajero@rosinelda.test" } } });
    expect((await call(userRoute.PATCH, "PATCH", { id: ids.cashier, json: { email: "otro@rosinelda.test" } })).status).toBe(422);
    expect((await call(userRoute.PATCH, "PATCH", { id: 999, json: { name: "X" } })).status).toBe(404);
  });

  it("deactivating closes the user's sessions at once; reactivating lets them log in again", async () => {
    const cashierToken = await login("cajero@rosinelda.test", "clave-caja-123");
    expect(await sessionsOf(ids.cashier)).toBe(1);

    expect((await call(userRoute.PATCH, "PATCH", { id: ids.cashier, json: { active: false } })).status).toBe(200);
    expect(await sessionsOf(ids.cashier)).toBe(0);
    expect(await state.app!.auth.resolveSession(cashierToken)).toBeNull();
    expect((await call(settingsRoute.GET, "GET", { token: cashierToken })).status).toBe(401);
    await expect(login("cajero@rosinelda.test", "clave-caja-123")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });

    expect((await call(userRoute.PATCH, "PATCH", { id: ids.cashier, json: { active: true } })).status).toBe(200);
    expect(await login("cajero@rosinelda.test", "clave-caja-123")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await t.db.select().from(users)).toHaveLength(3); // never deleted
  });

  it("safeguards: nobody deactivates themselves or changes their own role (409)", async () => {
    expect((await call(userRoute.PATCH, "PATCH", { id: ids.admin, json: { active: false } })).body).toMatchObject({ error: { code: "SELF_DEACTIVATION" } });
    expect((await call(userRoute.PATCH, "PATCH", { id: ids.admin, json: { role: "CASHIER" } })).body).toMatchObject({ error: { code: "SELF_ROLE_CHANGE" } });
    expect((await call(userRoute.PATCH, "PATCH", { id: ids.admin, json: { name: "Ana María" } })).status).toBe(200);
    expect(await row(ids.admin)).toMatchObject({ active: true, role: "ADMIN", name: "Ana María" });
  });

  it("the last active administrator cannot be deactivated or demoted", async () => {
    expect((await call(userRoute.PATCH, "PATCH", { id: ids.admin2, json: { active: false } })).status).toBe(200);
    // Make Carla an admin, then try to leave nobody: Ana may not touch herself, Carla is the other admin.
    expect((await call(userRoute.PATCH, "PATCH", { id: ids.cashier, json: { role: "ADMIN" } })).status).toBe(200);
    const carla = await login("cajero@rosinelda.test", "clave-caja-123");
    expect((await call(userRoute.PATCH, "PATCH", { token: carla, id: ids.admin, json: { role: "CASHIER" } })).status).toBe(200);
    // Now Carla is the only active admin: Ana (cashier now) cannot act, and Carla cannot remove herself.
    expect((await call(userRoute.PATCH, "PATCH", { token: carla, id: ids.cashier, json: { active: false } })).body).toMatchObject({ error: { code: "SELF_DEACTIVATION" } });
    const admins = await t.db.select().from(users).where(eq(users.role, "ADMIN"));
    expect(admins.filter((u) => u.active)).toHaveLength(1);
  });

  it("two administrators deactivating each other at the same time: one wins, an active admin always remains", async () => {
    const beto = await login("admin2@rosinelda.test", "clave-admin2-123");
    const ana = state.token!;
    // Both requests pass their permission check before either writes; the UoW serialises the writes.
    const results = await Promise.all([
      call(userRoute.PATCH, "PATCH", { token: ana, id: ids.admin2, json: { active: false } }),
      call(userRoute.PATCH, "PATCH", { token: beto, id: ids.admin, json: { active: false } }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([401, 403, 409]).toContain(statuses[1]);
    const activeAdmins = (await t.db.select().from(users).where(eq(users.role, "ADMIN"))).filter((u) => u.active);
    expect(activeAdmins).toHaveLength(1);
  });

  it("the same race through the service, where both actors are already past the session check", async () => {
    const [ana, beto] = await Promise.all([ids.admin, ids.admin2].map((id) => row(id)));
    const actor = (u: typeof ana) => ({ id: u.id, email: u.email, name: u.name, role: u.role, mustChangePassword: false });
    const outcomes = await Promise.allSettled([
      state.app!.users.update(ids.admin2, { active: false }, actor(ana)),
      state.app!.users.update(ids.admin, { active: false }, actor(beto)),
    ]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((o) => o.status === "rejected") as PromiseRejectedResult;
    expect(["FORBIDDEN", "LAST_ACTIVE_ADMIN"]).toContain(rejected.reason.code);
    expect((await t.db.select().from(users).where(eq(users.role, "ADMIN"))).filter((u) => u.active)).toHaveLength(1);
  });
});

describe("password reset (D-043)", () => {
  it("issues a new temporary password once, flags the change and closes the user's sessions", async () => {
    const cashierToken = await login("cajero@rosinelda.test", "clave-caja-123");
    const res = await call(resetRoute.POST, "POST", { id: ids.cashier });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.body).toMatchObject({ temporaryPassword: "Temporal2345abcd", user: { mustChangePassword: true } });
    expect(await state.app!.auth.resolveSession(cashierToken)).toBeNull();
    expect(await sessionsOf(ids.cashier)).toBe(0);
    await expect(login("cajero@rosinelda.test", "clave-caja-123")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect((await state.app!.auth.login({ email: "cajero@rosinelda.test", password: "Temporal2345abcd" })).user.mustChangePassword).toBe(true);
  });

  it("an administrator cannot reset their own password here (409) and an unknown user is 404", async () => {
    expect((await call(resetRoute.POST, "POST", { id: ids.admin })).body).toMatchObject({ error: { code: "SELF_PASSWORD_RESET" } });
    expect((await call(resetRoute.POST, "POST", { id: 999 })).status).toBe(404);
  });
});

describe("authorisation (D-020, D-043)", () => {
  it("a cashier gets 403 on every user-management route, even by direct fetch", async () => {
    const token = await login("cajero@rosinelda.test", "clave-caja-123");
    const responses = [
      await call(usersRoute.GET, "GET", { token }),
      await call(usersRoute.POST, "POST", { token, json: { name: "X", email: "x@rosinelda.test", role: "ADMIN" } }),
      await call(userRoute.PATCH, "PATCH", { token, id: ids.cashier, json: { role: "ADMIN" } }),
      await call(resetRoute.POST, "POST", { token, id: ids.admin }),
    ];
    expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403]);
    expect(await row(ids.cashier)).toMatchObject({ role: "CASHIER" });
  });

  it("without a session every route is 401", async () => {
    expect((await call(usersRoute.GET, "GET", { token: "" })).status).toBe(401);
    expect((await call(passwordRoute.PUT, "PUT", { token: "", json: {} })).status).toBe(401);
  });
});
