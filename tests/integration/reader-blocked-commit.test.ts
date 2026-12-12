import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { categories, settings } from "@/db/schema";
import { createDatabase, type Database } from "@/shared/db/client";
import { LocalDatabaseRestartRequiredError } from "@/shared/db/local-write-guard";
import { CommitAmbiguousError } from "@/shared/db/retry";
import { UnitOfWork } from "@/shared/db/uow";
import { holdLockInChildProcess } from "./helpers/external-writer";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// Investigation for D-019: can a READER in another process block our COMMIT,
// and does WAL prevent it? Observed behaviour is asserted. Since D-026,
// createDatabase switches local files to WAL; these tests keep libSQL's
// default rollback journal on purpose (journalMode: "delete") to document why.

let t: TestDatabase;
const extra: Database[] = [];

beforeEach(async () => {
  t = await createTestDatabase({ journalMode: "delete" });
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

async function journalMode(db: Database): Promise<string> {
  const res = await db.client.execute("PRAGMA journal_mode");
  return String(res.rows[0][0]);
}

/** One unit of work on a client with a short busy timeout. */
function writeOnce(busyTimeoutMs: number) {
  const writer = createDatabase({ url: t.url, busyTimeoutMs, journalMode: "delete" });
  extra.push(writer);
  const outcome = new UnitOfWork(writer.db).write(async (tx) => {
    await tx.insert(categories).values({ name: "lectura", slug: "lectura" });
    return "committed";
  });
  return { writer, outcome };
}

describe("COMMIT while another process holds a read transaction", () => {
  it("rollback journal (libSQL's default): the reader blocks COMMIT; it surfaces as ambiguous and the client needs a restart", async () => {
    expect(await journalMode(t)).toBe("delete");
    const reader = await holdLockInChildProcess(t.url, 1_500, "read");
    const { writer, outcome } = writeOnce(200);

    // BEGIN IMMEDIATE (RESERVED) coexists with the reader's SHARED lock; the body
    // runs, but COMMIT needs EXCLUSIVE and the reader holds it off past the timeout.
    const error = await outcome.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CommitAmbiguousError);
    expect(causedBy(LocalDatabaseRestartRequiredError)(error)).toBe(true);
    expect(writer.writeGuard!.restartRequired).not.toBeNull();

    await reader.done;
    writer.client.close(); // the "restart": closing rolls back the stranded transaction
    const [row] = await t.db.select({ n: sql<number>`count(*)` }).from(categories);
    expect(row.n).toBe(0);
  });

  it("WAL: the same reader does not block COMMIT", async () => {
    await t.client.execute("PRAGMA journal_mode = WAL");
    expect(await journalMode(t)).toBe("wal");
    const reader = await holdLockInChildProcess(t.url, 1_500, "read");
    const { writer, outcome } = writeOnce(200);

    await expect(outcome).resolves.toBe("committed");
    expect(writer.writeGuard!.restartRequired).toBeNull();
    await reader.done;
    const [row] = await t.db.select({ n: sql<number>`count(*)` }).from(categories);
    expect(row.n).toBe(1);
  });
});
