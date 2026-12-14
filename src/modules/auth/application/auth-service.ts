import { LOGIN_THROTTLE, countedFailures, lockedForMs, windowStart, type ThrottleRule } from "@/modules/auth/domain/login-throttle";
import type { SessionUser } from "@/modules/auth/domain/session-user";
import { InvalidCredentialsError } from "@/shared/errors";
import type {
  AttemptKey,
  AttemptKeyer,
  Clock,
  LoginAttemptStore,
  PasswordHasher,
  SessionRepository,
  SessionTokens,
  UserRepository,
} from "./ports";
import type { LoginInput } from "./login.dto";

/** Session lifetime: one work shift. Fixed expiry, no sliding renewal. */
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export type AuthServiceDeps = {
  users: UserRepository;
  sessions: SessionRepository;
  hasher: PasswordHasher;
  tokens: SessionTokens;
  clock: Clock;
  /** Login attempts for the rate limit (D-043). */
  attempts: LoginAttemptStore;
  /** HMAC of the e-mail and the IP under the server secret (D-043). */
  keyer: AttemptKeyer;
  sessionTtlMs?: number;
};

/** Where a login comes from; the client IP is optional (untrusted off Vercel). */
export type LoginContext = { ip?: string | null };

export type LoginResult = { user: SessionUser; token: string; expiresAt: number };

/** Rule of each key kind, and whether a successful login restarts its count. */
const RULES: Record<AttemptKey["kind"], { rule: ThrottleRule; resetOnSuccess: boolean }> = {
  email: { rule: LOGIN_THROTTLE.email, resetOnSuccess: true },
  ip: { rule: LOGIN_THROTTLE.ip, resetOnSuccess: false },
};

/** Login, session resolution and logout over database-backed opaque sessions. */
export class AuthService {
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly deps: AuthServiceDeps) {}

  /**
   * Verifies credentials and opens a session. Unknown e-mail, wrong password,
   * inactive account and a locked e-mail or IP all fail with the same 401 and
   * all pay one scrypt verification, so neither the response nor its timing
   * reveals which accounts exist or that a lock is on (D-020, D-043). While
   * locked the real password is never checked, not even a correct one, and
   * the attempt is not recorded, so the lock ends 15 minutes after the
   * failures that caused it.
   */
  async login(
    { email, password }: Pick<LoginInput, "email" | "password">,
    context: LoginContext = {},
  ): Promise<LoginResult> {
    const { users, sessions, hasher, tokens, clock, attempts, keyer } = this.deps;
    const now = clock.now();
    const keys: AttemptKey[] = [{ kind: "email", key: keyer.key("email", email) }];
    if (context.ip) keys.push({ kind: "ip", key: keyer.key("ip", context.ip) });

    if (await this.isLocked(keys, now)) {
      await hasher.verify(password, await this.getDummyHash());
      throw new InvalidCredentialsError();
    }

    const user = await users.findByEmail(email);
    const passwordOk = await hasher.verify(password, user?.passwordHash ?? (await this.getDummyHash()));
    const pruneBefore = windowStart(now, longestWindow());
    if (!user || !user.active || !passwordOk) {
      // Unknown e-mails count too, so a lock never reveals whether an account exists.
      await attempts.record(keys, now, false, pruneBefore);
      throw new InvalidCredentialsError();
    }
    // Recorded, never deleted: the success restarts the e-mail's count only (RULES), the IP's history stays.
    await attempts.record(keys, now, true, pruneBefore);

    const token = tokens.generate();
    const createdAt = clock.now();
    const expiresAt = createdAt + (this.deps.sessionTtlMs ?? SESSION_TTL_MS);
    await sessions.create({ tokenHash: tokens.hash(token), userId: user.id, createdAt, expiresAt });
    return { user: toSessionUser(user), token, expiresAt };
  }

  /**
   * The user behind a cookie token, or null if the token is missing, malformed,
   * unknown (e.g. tampered), expired, or belongs to a deactivated user.
   */
  async resolveSession(token: string | undefined): Promise<SessionUser | null> {
    const { sessions, tokens, clock } = this.deps;
    if (!token || !tokens.isWellFormed(token)) return null;
    const tokenHash = tokens.hash(token);
    const session = await sessions.findByTokenHash(tokenHash);
    if (!session) return null;
    if (session.expiresAt <= clock.now()) {
      await sessions.deleteByTokenHash(tokenHash);
      return null;
    }
    return session.user.active ? toSessionUser(session.user) : null;
  }

  /** Invalidates the session in the database; unknown tokens are a no-op. */
  async logout(token: string | undefined): Promise<void> {
    const { sessions, tokens } = this.deps;
    if (!token || !tokens.isWellFormed(token)) return;
    await sessions.deleteByTokenHash(tokens.hash(token));
  }

  /** Whether any key is over its limit at `now`. */
  private async isLocked(keys: readonly AttemptKey[], now: number): Promise<boolean> {
    for (const key of keys) {
      const { rule, resetOnSuccess } = RULES[key.kind];
      const recent = await this.deps.attempts.attemptsSince(key, windowStart(now, rule));
      if (lockedForMs(countedFailures(recent, now, rule, resetOnSuccess), now, rule) > 0) return true;
    }
    return false;
  }

  /** Hash of a random secret, used to equalise work when the e-mail is unknown or locked. */
  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.deps.hasher.hash(this.deps.tokens.generate());
    return this.dummyHash;
  }
}

/** Strips everything but the public identity fields. */
function toSessionUser(user: SessionUser): SessionUser {
  return { id: user.id, email: user.email, name: user.name, role: user.role, mustChangePassword: user.mustChangePassword };
}

/** The widest window of the rules, so purging never drops an attempt that still counts. */
function longestWindow(): ThrottleRule {
  return Object.values(LOGIN_THROTTLE).reduce((a, b) => (b.windowMs > a.windowMs ? b : a));
}
