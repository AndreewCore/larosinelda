import { randomBytes } from "node:crypto";

type Env = Record<string, string | undefined>;

/** Minimum length of AUTH_SECRET: 32 characters, i.e. at least 128 bits from `openssl rand -base64 32`. */
export const AUTH_SECRET_MIN_LENGTH = 32;

/** Production deployment without a usable AUTH_SECRET: the instance must not start (D-043, like D-022). */
export class AuthSecretConfigError extends Error {
  constructor(problem: string) {
    super(`AUTH_SECRET ${problem}. Add it in Vercel (Production and Preview) before deploying.`);
    this.name = "AuthSecretConfigError";
  }
}

/** Why AUTH_SECRET is unusable, or null. Names the variable, never its value. */
function secretProblem(secret: string | undefined): string | null {
  if (!secret?.trim()) return "is missing";
  if (secret.length < AUTH_SECRET_MIN_LENGTH) return `must have at least ${AUTH_SECRET_MIN_LENGTH} characters`;
  return null;
}

/** Called from instrumentation.ts: on Vercel production a missing or short secret stops the instance. */
export function assertAuthSecretConfigured(env: Env): void {
  if (env.VERCEL_ENV !== "production") return;
  const problem = secretProblem(env.AUTH_SECRET);
  if (problem) throw new AuthSecretConfigError(problem);
}

let ephemeral: Buffer | undefined;

/**
 * The server secret for HMAC keys. On Vercel production it must be set (there
 * is never a default there). Elsewhere (local, e2e, a preview without it) a
 * random per-process secret is used: the rate limit then lives as long as the
 * process, which is enough off production.
 */
export function resolveAuthSecret(env: Env): string | Buffer {
  const problem = secretProblem(env.AUTH_SECRET);
  if (!problem) return env.AUTH_SECRET!;
  if (env.VERCEL_ENV === "production") throw new AuthSecretConfigError(problem);
  ephemeral ??= randomBytes(32);
  return ephemeral;
}
