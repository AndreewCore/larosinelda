/**
 * Runs once when a server instance starts, before it handles requests. A
 * misconfigured production deployment fails here instead of serving pages
 * whose image uploads would break later (R6, D-014), or whose login rate
 * limit would key attempts with no server secret (D-043).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertImageStorageConfigured } = await import("@/shared/images/config");
  assertImageStorageConfigured(process.env);
  // D-043: no default HMAC secret in production; the login rate limit needs a real one.
  const { assertAuthSecretConfigured } = await import("@/shared/auth/auth-secret");
  assertAuthSecretConfigured(process.env);
}
