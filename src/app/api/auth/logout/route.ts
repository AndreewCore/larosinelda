import { cookies } from "next/headers";
import { readSessionToken } from "@/shared/auth/dal";
import { SESSION_COOKIE } from "@/shared/auth/session-cookie";
import { getContainer } from "@/shared/container";
import { handleRoute } from "@/shared/http";

/**
 * POST /api/auth/logout — deletes the session row (so the token is dead even
 * if a copy of the cookie survives) and clears the cookie. Idempotent: works
 * without a session, which is why it does not require one.
 */
export const POST = handleRoute(async () => {
  await getContainer().auth.logout(await readSessionToken());
  (await cookies()).delete(SESSION_COOKIE);
  return new Response(null, { status: 204 });
});
