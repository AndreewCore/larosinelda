import { and, asc, eq, gt, lte } from "drizzle-orm";
import { loginFailures, sessions, users } from "@/db/schema";
import type {
  LoginFailureStore,
  SessionRepository,
  StoredSession,
  UserCredentials,
  UserRepository,
} from "@/modules/auth/application/ports";
import type { DbExecutor } from "@/shared/db/client";

/** Users read through Drizzle. */
export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: DbExecutor) {}

  async findByEmail(email: string): Promise<UserCredentials | null> {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        active: users.active,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ?? null;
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
      .select({
        expiresAt: sessions.expiresAt,
        user: { id: users.id, email: users.email, name: users.name, role: users.role, active: users.active },
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }
}

/** Failed logins in `login_failures` (D-034). */
export class DrizzleLoginFailureStore implements LoginFailureStore {
  constructor(private readonly db: DbExecutor) {}

  async failuresSince(bucket: string, sinceMs: number): Promise<number[]> {
    const rows = await this.db
      .select({ failedAt: loginFailures.failedAt })
      .from(loginFailures)
      .where(and(eq(loginFailures.bucket, bucket), gt(loginFailures.failedAt, sinceMs)))
      .orderBy(asc(loginFailures.failedAt));
    return rows.map((row) => row.failedAt);
  }

  async recordFailure(buckets: readonly string[], at: number, pruneBeforeMs: number): Promise<void> {
    if (buckets.length === 0) return;
    await this.db.insert(loginFailures).values(buckets.map((bucket) => ({ bucket, failedAt: at })));
    // Pruning on write keeps the table at one window of rows without a scheduled job.
    await this.db.delete(loginFailures).where(lte(loginFailures.failedAt, pruneBeforeMs));
  }

  async clear(bucket: string): Promise<void> {
    await this.db.delete(loginFailures).where(eq(loginFailures.bucket, bucket));
  }
}
