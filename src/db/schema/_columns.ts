import { sql } from "drizzle-orm";
import { integer } from "drizzle-orm/sqlite-core";

/**
 * Current time in epoch milliseconds from the database clock. Leases and
 * timestamps use it so every instance agrees on "now" (ARCHITECTURE §3).
 */
export const DB_NOW_MS = sql`(CAST(unixepoch('subsec') * 1000 AS INTEGER))`;

/** `created_at` in epoch ms, filled by the database. */
export const createdAt = () => integer("created_at").notNull().default(DB_NOW_MS);

/** `updated_at` in epoch ms; writers must set it explicitly on update. */
export const updatedAt = () => integer("updated_at").notNull().default(DB_NOW_MS);

/** Boolean stored as 0/1 (paired with a CHECK in each table). */
export const flag = (name: string) => integer(name, { mode: "boolean" }).notNull().default(true);

/** SQL list literal for CHECK ... IN (...), from a constant tuple of values. */
export function sqlList(values: readonly string[]) {
  return sql.raw(values.map((v) => `'${v.replaceAll("'", "''")}'`).join(", "));
}
