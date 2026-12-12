import { createClient, type Client, type ResultSet } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import type { SQLiteTransaction } from "drizzle-orm/sqlite-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@/db/schema";
import { guardLocalClient, localDatabaseKey, type LocalWriteGuard } from "@/shared/db/local-write-guard";

export type Schema = typeof schema;
export type Db = LibSQLDatabase<Schema>;
export type Tx = SQLiteTransaction<"async", ResultSet, Schema, ExtractTablesWithRelations<Schema>>;
/** Anything repositories can run queries on: the database or an open transaction. */
export type DbExecutor = Db | Tx;

export type DatabaseConfig = {
  /** `file:…` locally (D-004) or `libsql://…` for Turso. */
  url: string;
  authToken?: string;
  /**
   * Busy timeout for local `file:` databases, in ms. SQLite waits this long for
   * a competing writer before raising SQLITE_BUSY; ignored by remote Turso.
   */
  busyTimeoutMs?: number;
  /** Longest wait for the process-wide write lock of a local file, in ms (D-019). */
  lockTimeoutMs?: number;
  /**
   * Journal mode of a local `file:` database (D-026): WAL by default, so a
   * reader in another process never blocks our COMMIT. `"delete"` keeps
   * libSQL's default rollback journal; only the test that documents why WAL
   * was adopted uses it. Ignored for `:memory:` and remote databases.
   */
  journalMode?: "wal" | "delete";
};

export type Database = {
  db: Db;
  /** For `file:` URLs, the guarded client: every write holds the file's process-wide mutex (D-019). */
  client: Client;
  /** Lock and health of a local file database; null for remote (Turso) and in-memory ones. */
  writeGuard: LocalWriteGuard | null;
};

/**
 * Opens a libSQL client and wraps it with Drizzle and the full schema. Local
 * `file:` clients are wrapped by the write guard, so all clients, repositories
 * and units of work on the same file in this process share one write mutex.
 */
export function createDatabase({ url, authToken, busyTimeoutMs = 5_000, lockTimeoutMs, journalMode = "wal" }: DatabaseConfig): Database {
  const raw = createClient({
    url,
    authToken: authToken || undefined,
    timeout: busyTimeoutMs,
  });
  const key = localDatabaseKey(url);
  if (key === null) return { db: drizzle({ client: raw, schema }), client: raw, writeGuard: null };
  // WAL is a property of the file and persists: switching once per client is idempotent.
  const init = journalMode === "wal" ? (c: Client) => c.execute("PRAGMA journal_mode = WAL") : undefined;
  const { client, guard } = guardLocalClient(raw, key, { lockTimeoutMs, init });
  return { db: drizzle({ client, schema }), client, writeGuard: guard };
}

let shared: Database | undefined;

/**
 * Process-wide database from the environment, created on first use so that
 * `next build` never needs a database. Throws if `TURSO_DATABASE_URL` is unset.
 */
export function getDatabase(): Database {
  if (!shared) {
    const url = process.env.TURSO_DATABASE_URL;
    if (!url) throw new Error("TURSO_DATABASE_URL is not set");
    shared = createDatabase({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  return shared;
}
