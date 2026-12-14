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
    /** Set when the password is a temporary one (new user or reset): the next login must replace it (D-043). */
    mustChangePassword: integer("must_change_password", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("users_role_check", sql`${t.role} IN (${sqlList(ROLES)})`),
    check("users_email_normalized", sql`${t.email} = lower(trim(${t.email})) AND length(${t.email}) BETWEEN 3 AND 254`),
    check("users_name_not_blank", sql`length(trim(${t.name})) > 0`),
    check("users_password_hash_format", sql`${t.passwordHash} LIKE 'scrypt$%'`),
    check("users_active_bool", sql`${t.active} IN (0, 1)`),
    check("users_must_change_password_bool", sql`${t.mustChangePassword} IN (0, 1)`),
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
 * OBSOLETE since D-043 (expand/contract): replaced by `login_attempts`. Kept
 * only so v1.3.3 keeps working between `db:migrate:prod` and the deploy of
 * v1.4.0; no code reads or writes it, and a later migration drops it.
 *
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

/** Which value a login attempt is counted against (D-043). */
export const LOGIN_ATTEMPT_KEY_KINDS = ["email", "ip"] as const;

/**
 * Login attempts for the rate limit (D-043, replaces `login_failures`). One
 * row per attempt and key kind. `key` is the HMAC-SHA-256 of the normalised
 * e-mail or of the client IP under a server secret, so neither is stored in
 * clear and a leaked table cannot be brute-forced back to addresses (R7).
 * Rows older than the window are purged on write.
 */
export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    keyKind: text("key_kind", { enum: LOGIN_ATTEMPT_KEY_KINDS }).notNull(),
    key: text("key").notNull(),
    at: integer("at").notNull(),
    success: integer("success", { mode: "boolean" }).notNull(),
  },
  (t) => [
    index("login_attempts_kind_key_at_idx").on(t.keyKind, t.key, t.at),
    index("login_attempts_at_idx").on(t.at),
    check("login_attempts_key_kind_check", sql`${t.keyKind} IN (${sqlList(LOGIN_ATTEMPT_KEY_KINDS)})`),
    check("login_attempts_key_hex", sql`length(${t.key}) = 64 AND ${t.key} NOT GLOB '*[^0-9a-f]*'`),
    check("login_attempts_success_bool", sql`${t.success} IN (0, 1)`),
  ],
);
