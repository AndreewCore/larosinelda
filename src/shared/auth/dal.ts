import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { CHOOSE_PASSWORD_PATH } from "@/modules/auth/application/navigation";
import type { Role } from "@/modules/auth/domain/roles";
import type { SessionUser } from "@/modules/auth/domain/session-user";
import { createAuthGuard } from "@/shared/auth/guard";
import { SESSION_COOKIE } from "@/shared/auth/session-cookie";
import { getContainer } from "@/shared/container";

/**
 * Data Access Layer for authentication (ARCHITECTURE §11). Every Route Handler
 * and every staff page checks the session here, against the database. The
 * proxy only redirects optimistically and is not a security boundary.
 */

/** Reads the raw session token from the request cookies. */
async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

// One database lookup per request even if several components ask. io() first:
// resolving checks expiry against the clock, and while Next prerenders a staff
// page at runtime that read must wait for the request instead of being logged
// as "unstable value Date.now()". During a request io() resolves at once.
const resolveCached = cache(async (token: string | undefined) => {
  await io();
  return getContainer().auth.resolveSession(token);
});

const guard = createAuthGuard(readSessionToken, resolveCached);

export const getSessionUser = guard.getSessionUser;
export const requireUser = guard.requireUser;
export const requireRole = guard.requireRole;
export const requirePermission = guard.requirePermission;
export { readSessionToken };

export type PageAccess = { user: SessionUser; allowed: boolean };

/**
 * Check for staff pages: redirects to /login without a valid session (the
 * cookie may exist but be expired or revoked), to «Elige tu contraseña» while
 * the password is temporary (D-043), and reports whether the role may see the
 * page, so the page renders an access-denied state instead of content.
 */
export async function getPageAccess(roles: readonly Role[], returnTo: string): Promise<PageAccess> {
  const user = await requireSignedInPageUser(returnTo);
  if (user.mustChangePassword) redirect(CHOOSE_PASSWORD_PATH);
  return { user, allowed: roles.includes(user.role) };
}

/**
 * The signed-in user of a page, temporary password or not; redirects to
 * /login without a session. Only the account pages use it directly.
 */
export async function requireSignedInPageUser(returnTo: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return user;
}
