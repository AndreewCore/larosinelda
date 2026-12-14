import type { LoginAttempt } from "@/modules/auth/domain/login-throttle";
import type { Role } from "@/modules/auth/domain/roles";

/** User record as the auth use cases need it, including the stored hash. */
export type UserCredentials = {
  id: number;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  passwordHash: string;
};

/** A user as the administration screen lists it (never the hash). */
export type UserSummary = Omit<UserCredentials, "passwordHash"> & { createdAt: number; updatedAt: number };

export interface UserRepository {
  /** Looks a user up by normalised e-mail. */
  findByEmail(email: string): Promise<UserCredentials | null>;
}

/** Writes and reads of user management (D-043); built on a transaction by the service. */
export interface UserAdminRepository {
  list(): Promise<UserSummary[]>;
  findById(id: number): Promise<(UserSummary & { passwordHash: string }) | null>;
  /** Inserts a user; null if the e-mail is already taken. */
  insert(user: { email: string; name: string; role: Role; passwordHash: string; mustChangePassword: boolean; now: number }): Promise<number | null>;
  update(id: number, changes: Partial<Pick<UserCredentials, "name" | "role" | "active">>, now: number): Promise<void>;
  setPassword(id: number, passwordHash: string, mustChangePassword: boolean, now: number): Promise<void>;
  /** Active administrators other than `excludingId`. */
  countOtherActiveAdmins(excludingId: number): Promise<number>;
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
  /** Closes every session of `userId` except the one whose hash is `exceptTokenHash`; returns how many. */
  deleteByUser(userId: number, exceptTokenHash?: string): Promise<number>;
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

/** What a login attempt is counted against. */
export type AttemptKeyKind = "email" | "ip";

/** Turns an e-mail or an IP into the opaque key stored for the rate limit (HMAC, D-043). */
export interface AttemptKeyer {
  key(kind: AttemptKeyKind, value: string): string;
}

export type AttemptKey = { kind: AttemptKeyKind; key: string };

/** Persistent record of login attempts for the rate limit (D-043); keys are opaque digests. */
export interface LoginAttemptStore {
  /** Attempts of `key` after `sinceMs`, ascending. */
  attemptsSince(key: AttemptKey, sinceMs: number): Promise<LoginAttempt[]>;
  /** Records one attempt under each key and purges rows at or before `pruneBeforeMs`. */
  record(keys: readonly AttemptKey[], at: number, success: boolean, pruneBeforeMs: number): Promise<void>;
}

/** Source of temporary passwords (CSPRNG in production). */
export type TemporaryPasswordSource = () => string;
