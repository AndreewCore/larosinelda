import { and, asc, count, desc, eq, gt, lte, ne } from "drizzle-orm";
import { loginAttempts, sessions, users } from "@/db/schema";
import type {
  AttemptKey,
  LoginAttemptStore,
  SessionRepository,
  StoredSession,
  UserAdminRepository,
  UserCredentials,
  UserRepository,
  UserSummary,
} from "@/modules/auth/application/ports";
import type { LoginAttempt } from "@/modules/auth/domain/login-throttle";
import type { Role } from "@/modules/auth/domain/roles";
import type { DbExecutor } from "@/shared/db/client";

const identity = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  active: users.active,
  mustChangePassword: users.mustChangePassword,
};

/** Users read through Drizzle. */
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: DbExecutor) {}

  async findByEmail(email: string): Promise<UserCredentials | null> {
    const [row] = await this.db
      .select({ ...identity, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ?? null;
  }
}

/** User management through Drizzle (D-043); the service builds it on its transaction. */
export class DrizzleUserAdminRepository implements UserAdminRepository {
  constructor(private readonly db: DbExecutor) {}

  async list(): Promise<UserSummary[]> {
    // Active first, then by name: the people who work today head the list.
    return this.db
      .select({ ...identity, createdAt: users.createdAt, updatedAt: users.updatedAt })
      .from(users)
      .orderBy(desc(users.active), asc(users.name), asc(users.id));
  }

  async findById(id: number): Promise<(UserSummary & { passwordHash: string }) | null> {
    const [row] = await this.db
      .select({ ...identity, createdAt: users.createdAt, updatedAt: users.updatedAt, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ?? null;
  }

  async insert(user: { email: string; name: string; role: Role; passwordHash: string; mustChangePassword: boolean; now: number }): Promise<number | null> {
    // The service runs this inside a write transaction, so check-then-insert cannot race.
    const [taken] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, user.email)).limit(1);
    if (taken) return null;
    const [row] = await this.db
      .insert(users)
      .values({
        email: user.email,
        name: user.name,
        role: user.role,
        passwordHash: user.passwordHash,
        mustChangePassword: user.mustChangePassword,
        createdAt: user.now,
        updatedAt: user.now,
      })
      .returning({ id: users.id });
    return row.id;
  }

  async update(id: number, changes: Partial<Pick<UserCredentials, "name" | "role" | "active">>, now: number): Promise<void> {
    const values = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
    await this.db.update(users).set({ ...values, updatedAt: now }).where(eq(users.id, id));
  }

  async setPassword(id: number, passwordHash: string, mustChangePassword: boolean, now: number): Promise<void> {
    await this.db.update(users).set({ passwordHash, mustChangePassword, updatedAt: now }).where(eq(users.id, id));
  }

  async countOtherActiveAdmins(excludingId: number): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.role, "ADMIN"), eq(users.active, true), ne(users.id, excludingId)));
    return row.n;
  }
}

/** Sessions stored by token hash; logout and expiry delete the row. */
export class DrizzleSessionRepository implements SessionRepository {
  constructor(private readonly db: DbExecutor) {}

  async create(session: { tokenHash: string; userId: number; createdAt: number; expiresAt: number }): Promise<void> {
    await this.db.insert(sessions).values(session);
  }

  async findByTokenHash(tokenHash: string): Promise<StoredSession | null> {
    const [row] = await this.db
      .select({ expiresAt: sessions.expiresAt, user: identity })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  async deleteByUser(userId: number, exceptTokenHash?: string): Promise<number> {
    const result = await this.db
      .delete(sessions)
      .where(exceptTokenHash ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, exceptTokenHash)) : eq(sessions.userId, userId));
    return result.rowsAffected;
  }
}

/** Login attempts in `login_attempts` (D-043). */
export class DrizzleLoginAttemptStore implements LoginAttemptStore {
  constructor(private readonly db: DbExecutor) {}

  async attemptsSince(key: AttemptKey, sinceMs: number): Promise<LoginAttempt[]> {
    return this.db
      .select({ at: loginAttempts.at, success: loginAttempts.success })
      .from(loginAttempts)
      .where(and(eq(loginAttempts.keyKind, key.kind), eq(loginAttempts.key, key.key), gt(loginAttempts.at, sinceMs)))
      .orderBy(asc(loginAttempts.at), asc(loginAttempts.id));
  }

  async record(keys: readonly AttemptKey[], at: number, success: boolean, pruneBeforeMs: number): Promise<void> {
    if (keys.length === 0) return;
    await this.db.insert(loginAttempts).values(keys.map((key) => ({ keyKind: key.kind, key: key.key, at, success })));
    // Purging on write keeps the table at one window of rows without a scheduled job.
    await this.db.delete(loginAttempts).where(lte(loginAttempts.at, pruneBeforeMs));
  }
}
