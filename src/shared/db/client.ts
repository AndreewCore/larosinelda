import { createClient, type Client, type ResultSet } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import type { SQLiteTransaction } from "drizzle-orm/sqlite-core";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@/db/schema";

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
};

export type Database = { db: Db; client: Client };

/** Opens a libSQL client and wraps it with Drizzle and the full schema. */
export function createDatabase({ url, authToken, busyTimeoutMs = 5_000 }: DatabaseConfig): Database {
  const client = createClient({
    url,
    authToken: authToken || undefined,
    timeout: busyTimeoutMs,
  });
  return { db: drizzle({ client, schema }), client };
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
