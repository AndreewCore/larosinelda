import { relative } from "node:path";
import { pathToFileURL } from "node:url";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { categories, sessions, settings } from "@/db/schema";
import { DrizzleSessionRepository } from "@/modules/auth/infrastructure/drizzle-auth-repositories";
import { createDatabase, type Database } from "@/shared/db/client";
import {
  getLocalWriteLock,
  localDatabaseKey,
  WriteLockReentryError,
  WriteLockTimeoutError,
} from "@/shared/db/local-write-guard";
import { UnitOfWork } from "@/shared/db/uow";
import { insertRow, validRow, type Baseline } from "./helpers/rows";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// D-019: every write to a local file goes through one process-wide FIFO mutex.

let t: TestDatabase;
const extra: Database[] = [];

beforeEach(async () => {
  t = await createTestDatabase();
  await t.db.insert(settings).values({ id: 1 });
});
afterEach(() => {
  for (const d of extra.splice(0)) d.client.close();
  t.close();
});

/** Another client on the same file, closed after the test. */
function openAnother(url: string, options: { lockTimeoutMs?: number } = {}): Database {
  const d = createDatabase({ url, ...options });
  extra.push(d);
  return d;
}

/** The path inside a `file:` URL. */
const pathOf = (url: string) => url.slice("file:".length);

/** True if `type` appears in the error's cause chain (Drizzle wraps driver-level errors). */
function causedBy(type: abstract new (...args: never[]) => Error) {
  return (error: unknown): boolean => {
    for (let e = error; e; e = (e as { cause?: unknown }).cause) if (e instanceof type) return true;
    return false;
  };
}

async function settingsVersion(): Promise<number> {
  const [row] = await t.db.select({ v: settings.version }).from(settings);
  return row.v;
}

async function categoryCount(): Promise<number> {
  const [row] = await t.db.select({ n: sql<number>`count(*)` }).from(categories);
  return row.n;
}

/** Read-modify-write in two statements: correct only if the transactions never interleave. */
async function bumpVersion(uow: UnitOfWork, label: string): Promise<void> {
  await uow.write(async (tx) => {
    const [row] = await tx.select({ v: settings.version }).from(settings);
    await new Promise((resolve) => setTimeout(resolve, 1)); // yield mid-transaction
    await tx.update(settings).set({ version: row.v + 1 }).where(eq(settings.id, 1));
    await tx.insert(categories).values({ name: label, slug: label });
  });
}

describe("one mutex per database file", () => {
  it("canonicalises every spelling of the same file to one key and one mutex", () => {
    const path = pathOf(t.url);
    const spellings = [t.url, `file:${relative(process.cwd(), path)}`, pathToFileURL(path).href, `${t.url}?mode=rw`];
    const keys = new Set(spellings.map(localDatabaseKey));
    expect(keys.size).toBe(1);
    const clients = spellings.slice(0, 3).map((url) => openAnother(url));
    for (const c of clients) expect(c.writeGuard!.lock).toBe(t.writeGuard!.lock);
    expect(getLocalWriteLock(localDatabaseKey(t.url)!)).toBe(t.writeGuard!.lock);
  });

  it("has no process lock for remote or in-memory databases", () => {
    expect(localDatabaseKey("libsql://example.turso.io")).toBeNull();
    expect(localDatabaseKey("https://example.turso.io")).toBeNull();
    expect(localDatabaseKey("file::memory:")).toBeNull();
    expect(localDatabaseKey(":memory:")).toBeNull();
  });

  it("routes every write path through the shared mutex, and no plain read", async () => {
    const lock = t.writeGuard!.lock;
    const other = openAnother(t.url);
    const users = await insertRow(t.client, "users", validRow.users({} as Baseline));
    const sessionRepo = new DrizzleSessionRepository(other.db);
    // A new client switches the file to WAL once, under the lock, on its first
    // operation (D-026); do it before counting so each count is that write's own.
    await other.client.execute("SELECT 1");
    const count = async (op: () => Promise<unknown>) => {
      const before = lock.acquisitions;
      await op();
      return lock.acquisitions - before;
    };

    // Writes: repositories (auth sessions), UoW, plain Drizzle, batch, raw SQL, another client.
    expect(await count(() => sessionRepo.create({ tokenHash: "a".repeat(64), userId: users, createdAt: 1, expiresAt: 2 }))).toBe(1);
    expect(await count(() => sessionRepo.deleteByTokenHash("a".repeat(64)))).toBe(1);
    expect(await count(() => new UnitOfWork(t.db).write((tx) => tx.insert(categories).values({ name: "A", slug: "a" })))).toBe(1);
    expect(await count(() => other.db.insert(categories).values({ name: "B", slug: "b" }))).toBe(1);
    expect(
      await count(() =>
        t.db.batch([t.db.insert(categories).values({ name: "C", slug: "c" }), t.db.update(settings).set({ version: 9 })]),
      ),
    ).toBe(1);
    expect(await count(() => t.client.executeMultiple("UPDATE settings SET version = 10; UPDATE settings SET version = 11;"))).toBe(1);
    expect(await count(() => other.client.execute("/* comment */ INSERT INTO categories (name, slug) VALUES ('D', 'd')"))).toBe(1);

    // Reads outside a transaction take no lock.
    expect(await count(() => t.db.select().from(sessions))).toBe(0);
    expect(await count(() => other.client.execute("  select count(*) from categories"))).toBe(0);
    expect(await categoryCount()).toBe(4);
  });
});

describe("concurrent writes in one process", () => {
  it("serialises concurrent units of work from many UoW instances without SQLITE_BUSY or lost updates", async () => {
    const n = 25;
    await Promise.all(Array.from({ length: n }, (_, i) => bumpVersion(new UnitOfWork(t.db), `uow-${i}`)));
    expect(await settingsVersion()).toBe(1 + n);
    expect(await categoryCount()).toBe(n);
    expect(t.writeGuard!.lock.maxQueued).toBeGreaterThan(1);
    expect(t.writeGuard!.restartRequired).toBeNull();
  });

  it("serialises writes from several clients opened on the same file under different URLs", async () => {
    const path = pathOf(t.url);
    const clients = [t, openAnother(`file:${relative(process.cwd(), path)}`), openAnother(pathToFileURL(path).href)];
    const writes = Array.from({ length: 30 }, (_, i) => {
      const c = clients[i % clients.length];
      // Mix transactional units with autocommit writes on every client.
      return i % 2 === 0
        ? bumpVersion(new UnitOfWork(c.db), `c-${i}`)
        : c.db.insert(categories).values({ name: `auto-${i}`, slug: `auto-${i}` });
    });
    await Promise.all(writes);
    expect(await settingsVersion()).toBe(1 + 15);
    expect(await categoryCount()).toBe(30);
    expect(clients.every((c) => c.writeGuard!.restartRequired === null)).toBe(true);
  });

  it("commits N queued writes, granted in arrival order", async () => {
    const n = 40;
    const started: number[] = [];
    const uow = new UnitOfWork(t.db);
    const lock = t.writeGuard!.lock;
    const before = lock.acquisitions;
    const results = await Promise.all(
      Array.from({ length: n }, (_, i) =>
        uow.write(async (tx) => {
          started.push(i);
          await tx.insert(categories).values({ name: `q-${i}`, slug: `q-${i}` });
          return i;
        }),
      ),
    );
    expect(results).toEqual(Array.from({ length: n }, (_, i) => i));
    expect(started).toEqual(results);
    expect(lock.acquisitions - before).toBe(n);
    expect(lock.maxQueued).toBe(n - 1);
    expect(lock.isLocked).toBe(false);
    expect(await categoryCount()).toBe(n);
  });
});

describe("no recursive acquisition", () => {
  it("rejects a write through the database inside a unit of work instead of deadlocking", async () => {
    const uow = new UnitOfWork(t.db);
    await expect(
      uow.write(async (tx) => {
        await tx.insert(categories).values({ name: "dentro", slug: "dentro" });
        await t.db.insert(categories).values({ name: "fuera", slug: "fuera" }); // wrong handle
      }),
    ).rejects.toSatisfy(causedBy(WriteLockReentryError));
    await expect(uow.write(async () => uow.write(async () => 1))).rejects.toBeInstanceOf(WriteLockReentryError);
    // The failed unit rolled back and released the lock: later writes proceed.
    expect(t.writeGuard!.lock.isLocked).toBe(false);
    await bumpVersion(uow, "despues");
    expect(await categoryCount()).toBe(1);
  });

  it("still allows reads through the database inside a unit of work", async () => {
    const n = await new UnitOfWork(t.db).write(async (tx) => {
      await tx.insert(categories).values({ name: "x", slug: "x" });
      const [row] = await t.db.select({ n: sql<number>`count(*)` }).from(settings);
      return row.n;
    });
    expect(n).toBe(1);
  });

  it("a transaction opened outside a unit of work times out instead of hanging on a nested write", async () => {
    const d = openAnother(t.url, { lockTimeoutMs: 100 });
    await expect(
      d.db.transaction(async () => {
        await d.db.insert(categories).values({ name: "y", slug: "y" });
      }),
    ).rejects.toSatisfy(causedBy(WriteLockTimeoutError));
    expect(t.writeGuard!.lock.isLocked).toBe(false);
    expect(await categoryCount()).toBe(0);
  });
});
