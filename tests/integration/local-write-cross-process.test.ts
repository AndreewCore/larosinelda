import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categories, settings } from "@/db/schema";
import { createDatabase, type Database } from "@/shared/db/client";
import { LocalDatabaseRestartRequiredError } from "@/shared/db/local-write-guard";
import { UnitOfWork } from "@/shared/db/uow";
import { holdWriteLockInChildProcess } from "./helpers/external-writer";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// D-019: the process-local mutex cannot coordinate other processes. These tests
// document what happens when another process holds the file, and the upstream
// @libsql/client defect that makes automatic recovery unsafe.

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

function causedBy(type: abstract new (...args: never[]) => Error) {
  return (error: unknown): boolean => {
    for (let e = error; e; e = (e as { cause?: unknown }).cause) if (e instanceof type) return true;
    return false;
  };
}

/** Simulates a process restart: a brand-new client with a fresh connection pool. */
function freshClient(busyTimeoutMs = 5_000): Database {
  const d = createDatabase({ url: t.url, busyTimeoutMs });
  extra.push(d);
  return d;
}

/** Writes one category through a unit of work, counting body runs and retry waits. */
function insertCategory(db: Database, slug: string) {
  const sleep = vi.fn(async () => {});
  let bodyRuns = 0;
  const outcome = new UnitOfWork(db.db).write(
    async (tx) => {
      bodyRuns++;
      await tx.insert(categories).values({ name: slug, slug });
      return "committed";
    },
    { sleep },
  );
  return { outcome, sleep, bodyRuns: () => bodyRuns };
}

describe("another process holding the database", () => {
  it("a lock released within the busy timeout is simply waited for", async () => {
    const external = await holdWriteLockInChildProcess(t.url, 300);
    const contender = freshClient(5_000);
    const { outcome, sleep } = insertCategory(contender, "toppings");
    await expect(outcome).resolves.toBe("committed");
    await external.done;
    expect(sleep).not.toHaveBeenCalled();
    expect(contender.writeGuard!.restartRequired).toBeNull();
    const [row] = await t.db.select({ v: settings.version }).from(settings);
    expect(row.v).toBe(2); // the external process's commit is there too
  });

  it("a lock held past the busy timeout marks the local client as requiring a restart, without retrying on it", async () => {
    const external = await holdWriteLockInChildProcess(t.url, 1_500);
    const contender = freshClient(200);
    const { outcome, sleep, bodyRuns } = insertCategory(contender, "toppings");
    await expect(outcome).rejects.toSatisfy(causedBy(LocalDatabaseRestartRequiredError));

    // No retry on a possibly contaminated client: one attempt, BEGIN refused, body never ran.
    expect(sleep).not.toHaveBeenCalled();
    expect(bodyRuns()).toBe(0);
    expect(contender.writeGuard!.restartRequired).toBeInstanceOf(LocalDatabaseRestartRequiredError);

    // The client stays refused even after the other process is gone: it needs a restart.
    await external.done;
    await expect(contender.db.select().from(settings)).rejects.toSatisfy(causedBy(LocalDatabaseRestartRequiredError));
    await expect(insertCategory(contender, "again").outcome).rejects.toSatisfy(causedBy(LocalDatabaseRestartRequiredError));
    contender.client.close();

    // After the "restart" (a new client) writes work again and nothing was half-written.
    const restarted = freshClient();
    await expect(insertCategory(restarted, "after-restart").outcome).resolves.toBe("committed");
    const rows = await restarted.db.select({ slug: categories.slug }).from(categories);
    expect(rows.map((r) => r.slug)).toEqual(["after-restart"]);
  });
});

describe("upstream defect behind the restart rule (raw @libsql/client 0.18.0, no guard)", () => {
  it("after BEGIN IMMEDIATE fails with SQLITE_BUSY, the same client cannot commit even once the lock is free", async () => {
    // Minimal reproduction, also in DECISIONS D-019. The prepared BEGIN that
    // failed is not reset and its connection goes back to the pool; every COMMIT
    // on it then fails with "SQL statements in progress" until the statement is
    // garbage-collected. Upstream: tursodatabase/libsql-client-ts #352, #361.
    const blocker = createClient({ url: t.url });
    const victim = createClient({ url: t.url, timeout: 0 });
    try {
      const held = await blocker.transaction("write");
      await held.execute("UPDATE settings SET version = version + 1");
      await expect(victim.transaction("write")).rejects.toMatchObject({ code: "SQLITE_BUSY" });
      await held.commit();

      const retry = await victim.transaction("write"); // BEGIN now succeeds…
      await retry.execute("INSERT INTO categories (name, slug) VALUES ('x', 'x')");
      await expect(retry.commit()).rejects.toThrow(/SQL statements in progress/); // …but COMMIT never does
      retry.close();
    } finally {
      victim.close();
      blocker.close();
    }
    const [row] = await t.db.select({ n: sql<number>`count(*)` }).from(categories);
    expect(row.n).toBe(0);
  });
});
