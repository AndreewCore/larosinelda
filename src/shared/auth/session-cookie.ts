/** Name of the httpOnly cookie that carries the opaque session token. */
export const SESSION_COOKIE = "rosinelda_session";

/**
 * Cookie attributes for the session token. `secure` is always on: browsers
 * treat http://localhost as a secure context, so local runs still work.
 */
export function sessionCookieOptions(expiresAt: number) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    expires: new Date(expiresAt),
  };
}
