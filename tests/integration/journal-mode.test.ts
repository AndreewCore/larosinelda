import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type Database } from "@/shared/db/client";
import { UnitOfWork } from "@/shared/db/uow";

// D-026: createDatabase puts local file databases in WAL (a reader in another
// process no longer blocks COMMIT, see reader-blocked-commit.test.ts), and
// leaves :memory: and remote databases alone. The D-019 mutex is unchanged.

let dir: string;
const opened: Database[] = [];
const open = (url: string, journalMode?: "wal" | "delete") => {
  const d = createDatabase({ url, journalMode });
  opened.push(d);
  return d;
};
const mode = async (d: Database) => String((await d.client.execute("PRAGMA journal_mode")).rows[0][0]);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rosinelda-wal-"));
});
afterEach(() => {
  for (const d of opened.splice(0)) d.client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("journal mode of createDatabase (D-026)", () => {
  it("a file: database is in WAL from its first operation, and it persists for other clients", async () => {
    const url = `file:${join(dir, "a.db")}`;
    const d = open(url);
    expect(await mode(d)).toBe("wal");
    expect(await mode(open(url, "delete"))).toBe("wal"); // WAL is a property of the file
  });

  it(":memory: is left alone (no file to put in WAL)", async () => {
    expect(await mode(open(":memory:"))).toBe("memory");
  });

  it('journalMode "delete" keeps libSQL\'s default rollback journal', async () => {
    expect(await mode(open(`file:${join(dir, "b.db")}`, "delete"))).toBe("delete");
  });

  it("a second client's first operation inside another client's unit of work does not deadlock on the file lock", async () => {
    const url = `file:${join(dir, "c.db")}`;
    const a = open(url);
    await a.client.execute("CREATE TABLE t (x INTEGER)");
    const b = open(url);
    const seen = await new UnitOfWork(a.db).write(async (tx) => {
      await tx.run("INSERT INTO t VALUES (1)");
      // b has not run its WAL init yet; it must not wait for the lock a holds.
      return (await b.client.execute("SELECT count(*) AS n FROM t")).rows[0].n;
    });
    expect(seen).toBe(0); // b reads the last committed state
    expect((await b.client.execute("SELECT count(*) AS n FROM t")).rows[0].n).toBe(1);
  });

  it("remote URLs never get a local guard or a PRAGMA (nothing is sent until used)", () => {
    const remote = createDatabase({ url: "http://127.0.0.1:1" });
    opened.push(remote);
    expect(remote.writeGuard).toBeNull();
  });
});
