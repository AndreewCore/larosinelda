/**
 * Runs once when a server instance starts, before it handles requests. A
 * misconfigured production deployment fails here instead of serving pages
 * whose image uploads would break later (R6, D-014).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertImageStorageConfigured } = await import("@/shared/images/config");
  assertImageStorageConfigured(process.env);
}
