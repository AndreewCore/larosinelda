import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDatabase, type Database } from "@/shared/db/client";

const MIGRATIONS = fileURLToPath(new URL("../../../drizzle", import.meta.url));

export type TestDatabase = Database & { url: string; close: () => void };

/**
 * Fresh libSQL database in a temporary file with the real migrations applied.
 * A file (not `:memory:`) so the client keeps a pool of connections and
 * concurrent writers behave as in production (TEST_PLAN).
 */
export async function createTestDatabase(options: { busyTimeoutMs?: number; journalMode?: "wal" | "delete" } = {}): Promise<TestDatabase> {
  const dir = mkdtempSync(join(tmpdir(), "rosinelda-it-"));
  const url = `file:${join(dir, "test.db")}`;
  const database = createDatabase({ url, busyTimeoutMs: options.busyTimeoutMs ?? 5_000, journalMode: options.journalMode });
  await migrate(database.db, { migrationsFolder: MIGRATIONS });
  return {
    ...database,
    url,
    close: () => {
      database.client.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
