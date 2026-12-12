import { createHash } from "node:crypto";
import { LOGIN_THROTTLE, lockedForMs, windowStart } from "@/modules/auth/domain/login-throttle";
import type { SessionUser } from "@/modules/auth/domain/session-user";
import { InvalidCredentialsError, TooManyLoginAttemptsError } from "@/shared/errors";
import type {
  Clock,
  LoginFailureStore,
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
  /** Failed-login record for the rate limit (D-034). */
  failures: LoginFailureStore;
  sessionTtlMs?: number;
};

/** Where a login comes from; the client IP is optional (unknown off Vercel). */
export type LoginContext = { ip?: string | null };

export type LoginResult = { user: SessionUser; token: string; expiresAt: number };

/** Login, session resolution and logout over database-backed opaque sessions. */
export class AuthService {
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly deps: AuthServiceDeps) {}

  /**
   * Verifies credentials and opens a session. Unknown e-mail, wrong password
   * and inactive account all fail the same way and all pay one scrypt
   * verification, so neither the response nor its timing reveals which
   * accounts exist. After too many failures for the e-mail or the IP it
   * answers 429 without checking the password, even a correct one (D-034).
   */
  async login(
    { email, password }: Pick<LoginInput, "email" | "password">,
    context: LoginContext = {},
  ): Promise<LoginResult> {
    const { users, sessions, hasher, tokens, clock, failures } = this.deps;
    const now = clock.now();
    const emailBucket = throttleBucket("email", email);
    const ipBucket = context.ip ? throttleBucket("ip", context.ip) : null;
    await this.assertNotThrottled(emailBucket, ipBucket, now);

    const user = await users.findByEmail(email);
    const passwordOk = await hasher.verify(password, user?.passwordHash ?? (await this.getDummyHash()));
    if (!user || !user.active || !passwordOk) {
      // Unknown e-mails count too, so a 429 never reveals whether an account exists.
      const pruneBefore = windowStart(now, longestWindow());
      await failures.recordFailure(ipBucket ? [emailBucket, ipBucket] : [emailBucket], now, pruneBefore);
      throw new InvalidCredentialsError();
    }
    // Only the account's counter resets: a valid login must not unlock an IP that is guessing other accounts.
    await failures.clear(emailBucket);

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

  /** Throws 429 while the e-mail or the IP is over its limit, with the wait until it reopens. */
  private async assertNotThrottled(emailBucket: string, ipBucket: string | null, now: number): Promise<void> {
    const { failures } = this.deps;
    const checks: Array<[string, (typeof LOGIN_THROTTLE)[keyof typeof LOGIN_THROTTLE]]> = [[emailBucket, LOGIN_THROTTLE.email]];
    if (ipBucket) checks.push([ipBucket, LOGIN_THROTTLE.ip]);
    let waitMs = 0;
    for (const [bucket, rule] of checks) {
      const recent = await failures.failuresSince(bucket, windowStart(now, rule));
      waitMs = Math.max(waitMs, lockedForMs(recent, now, rule));
    }
    if (waitMs > 0) throw new TooManyLoginAttemptsError(Math.ceil(waitMs / 1000));
  }

  /** Hash of a random secret, used to equalise work when the e-mail is unknown. */
  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.deps.hasher.hash(this.deps.tokens.generate());
    return this.dummyHash;
  }
}

/** Strips everything but the public identity fields. */
function toSessionUser(user: SessionUser): SessionUser {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

/** Opaque bucket id: neither the typed e-mail nor the IP is stored in clear (R7). */
export function throttleBucket(scope: "email" | "ip", value: string): string {
  return createHash("sha256").update(`${scope}:${value}`, "utf8").digest("hex");
}

/** The widest window of the rules, so pruning never drops a failure that still counts. */
function longestWindow() {
  return Object.values(LOGIN_THROTTLE).reduce((a, b) => (b.windowMs > a.windowMs ? b : a));
}
