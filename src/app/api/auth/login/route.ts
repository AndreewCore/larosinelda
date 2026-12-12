import { cookies } from "next/headers";
import { LoginSchema } from "@/modules/auth/application/login.dto";
import { resolvePostLoginPath } from "@/modules/auth/application/navigation";
import { clientIp } from "@/shared/auth/client-ip";
import { SESSION_COOKIE, sessionCookieOptions } from "@/shared/auth/session-cookie";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/**
 * POST /api/auth/login — public by design (no session yet). Opens a session
 * and sets the httpOnly cookie; failures are a uniform 401 INVALID_CREDENTIALS,
 * and too many of them for the e-mail or the IP a 429 with Retry-After (D-034).
 */
export const POST = handleRoute(async (request) => {
  const input = await parseJsonBody(request, LoginSchema);
  const { user, token, expiresAt } = await getContainer().auth.login(input, { ip: clientIp(request.headers) });
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return Response.json({ user, redirectTo: resolvePostLoginPath(user.role, input.next) });
});
