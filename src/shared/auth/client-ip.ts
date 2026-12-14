type Env = Record<string, string | undefined>;

/**
 * Client IP for the login rate limit (D-034, D-043). On Vercel the first
 * value of `x-forwarded-for` is the client: the platform overwrites the
 * header a client sends "to prevent IP spoofing" (Vercel request-headers
 * docs). Anywhere else (local `next start`, e2e) nothing rewrites it, so a
 * client could pick any address and dodge the per-IP limit or lock out
 * someone else's: there it is ignored and only the per-e-mail limit applies.
 * Returns null when the IP is unknown or untrusted.
 */
export function clientIp(headers: Headers, env: Env = process.env): string | null {
  if (env.VERCEL !== "1") return null;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded ? forwarded.slice(0, 64) : null;
}
