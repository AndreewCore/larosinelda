import type { SessionUser } from "@/modules/auth/domain/session-user";
import { InvalidCredentialsError } from "@/shared/errors";
import type { Clock, PasswordHasher, SessionRepository, SessionTokens, UserRepository } from "./ports";
import type { LoginInput } from "./login.dto";

/** Session lifetime: one work shift. Fixed expiry, no sliding renewal. */
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export type AuthServiceDeps = {
  users: UserRepository;
  sessions: SessionRepository;
  hasher: PasswordHasher;
  tokens: SessionTokens;
  clock: Clock;
  sessionTtlMs?: number;
};

export type LoginResult = { user: SessionUser; token: string; expiresAt: number };

/** Login, session resolution and logout over database-backed opaque sessions. */
export class AuthService {
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly deps: AuthServiceDeps) {}

  /**
   * Verifies credentials and opens a session. Unknown e-mail, wrong password
   * and inactive account all fail the same way and all pay one scrypt
   * verification, so neither the response nor its timing reveals which
   * accounts exist.
   */
  async login({ email, password }: Pick<LoginInput, "email" | "password">): Promise<LoginResult> {
    const { users, sessions, hasher, tokens, clock } = this.deps;
    const user = await users.findByEmail(email);
    const passwordOk = await hasher.verify(password, user?.passwordHash ?? (await this.getDummyHash()));
    if (!user || !user.active || !passwordOk) throw new InvalidCredentialsError();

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
