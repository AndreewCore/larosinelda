import type { Role } from "@/modules/auth/domain/roles";

/** User record as the auth use cases need it, including the stored hash. */
export type UserCredentials = {
  id: number;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  passwordHash: string;
};

export interface UserRepository {
  /** Looks a user up by normalised e-mail. */
  findByEmail(email: string): Promise<UserCredentials | null>;
}

export type StoredSession = {
  expiresAt: number;
  user: Omit<UserCredentials, "passwordHash">;
};

export interface SessionRepository {
  create(session: { tokenHash: string; userId: number; createdAt: number; expiresAt: number }): Promise<void>;
  /** The session with this token hash and its user, or null. */
  findByTokenHash(tokenHash: string): Promise<StoredSession | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /** Constant-time comparison; false (never throws) for malformed hashes. */
  verify(password: string, storedHash: string): Promise<boolean>;
}

export interface SessionTokens {
  /** New opaque random token for the cookie. */
  generate(): string;
  /** Digest stored in the database instead of the token. */
  hash(token: string): string;
  /** Cheap shape check before touching the database. */
  isWellFormed(token: string): boolean;
}

export interface Clock {
  /** Current time in epoch milliseconds. */
  now(): number;
}

/** Persistent record of failed logins for the rate limit (D-034); buckets are opaque digests. */
export interface LoginFailureStore {
  /** Failure timestamps of `bucket` after `sinceMs`, ascending. */
  failuresSince(bucket: string, sinceMs: number): Promise<number[]>;
  /** Records one failure in each bucket and drops rows at or before `pruneBeforeMs`. */
  recordFailure(buckets: readonly string[], at: number, pruneBeforeMs: number): Promise<void>;
  /** Forgets the failures of one bucket (after a successful login). */
  clear(bucket: string): Promise<void>;
}
