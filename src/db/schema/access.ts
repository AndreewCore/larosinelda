import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, flag, sqlList, updatedAt } from "./_columns";
import { ROLES } from "./enums";

/** Staff accounts. E-mails are stored normalised (trimmed, lower-case). */
export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    role: text("role", { enum: ROLES }).notNull(),
    passwordHash: text("password_hash").notNull(),
    active: flag("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("users_role_check", sql`${t.role} IN (${sqlList(ROLES)})`),
    check("users_email_normalized", sql`${t.email} = lower(trim(${t.email})) AND length(${t.email}) BETWEEN 3 AND 254`),
    check("users_name_not_blank", sql`length(trim(${t.name})) > 0`),
    check("users_password_hash_format", sql`${t.passwordHash} LIKE 'scrypt$%'`),
    check("users_active_bool", sql`${t.active} IN (0, 1)`),
  ],
);

/** Server-side sessions: only the SHA-256 of the opaque token is stored. */
export const sessions = sqliteTable(
  "sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tokenHash: text("token_hash").notNull().unique(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
    check("sessions_token_hash_hex", sql`length(${t.tokenHash}) = 64 AND ${t.tokenHash} NOT GLOB '*[^0-9a-f]*'`),
    check("sessions_expiry_after_creation", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

/**
 * Failed logins kept for the rate limit (D-034). `bucket` is the SHA-256 of
 * `email:<address>` or `ip:<address>`, so neither the typed e-mail nor the
 * visitor's IP is stored in clear (R7); rows older than the window are pruned.
 */
export const loginFailures = sqliteTable(
  "login_failures",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    bucket: text("bucket").notNull(),
    failedAt: integer("failed_at").notNull(),
  },
  (t) => [
    index("login_failures_bucket_failed_at_idx").on(t.bucket, t.failedAt),
    index("login_failures_failed_at_idx").on(t.failedAt),
    check("login_failures_bucket_hex", sql`length(${t.bucket}) = 64 AND ${t.bucket} NOT GLOB '*[^0-9a-f]*'`),
  ],
);
