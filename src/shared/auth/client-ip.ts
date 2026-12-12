/**
 * Client IP for the login rate limit (D-034). On Vercel `x-real-ip` and
 * `x-forwarded-for` are set by the platform, which overwrites what the client
 * sends ("to prevent IP spoofing", Vercel request-headers docs). Elsewhere
 * (local `next start`) they are untrusted; the per-e-mail limit still applies.
 * Returns null when no address is present.
 */
export function clientIp(headers: Headers): string | null {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded ? forwarded.slice(0, 64) : null;
}
