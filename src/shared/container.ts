import { AuthService, type AuthServiceDeps } from "@/modules/auth/application/auth-service";
import type { Clock } from "@/modules/auth/application/ports";
import {
  DrizzleSessionRepository,
  DrizzleUserRepository,
} from "@/modules/auth/infrastructure/drizzle-auth-repositories";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { sessionTokens } from "@/modules/auth/infrastructure/session-tokens";
import { getDatabase, type Database } from "@/shared/db/client";
import { UnitOfWork } from "@/shared/db/uow";

export const systemClock: Clock = { now: () => Date.now() };

/** Manual dependency injection: wires use cases to their adapters. Tests pass overrides. */
export function createContainer(database: Database, overrides: Partial<AuthServiceDeps> = {}) {
  const { db } = database;
  return {
    db,
    uow: new UnitOfWork(db),
    auth: new AuthService({
      users: new DrizzleUserRepository(db),
      sessions: new DrizzleSessionRepository(db),
      hasher: new ScryptPasswordHasher(),
      tokens: sessionTokens,
      clock: systemClock,
      ...overrides,
    }),
  };
}

export type Container = ReturnType<typeof createContainer>;

let container: Container | undefined;

/** Process-wide container over the environment database, built on first use. */
export function getContainer(): Container {
  container ??= createContainer(getDatabase());
  return container;
}
