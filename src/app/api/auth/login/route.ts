import { cookies } from "next/headers";
import { LoginSchema } from "@/modules/auth/application/login.dto";
import { postLoginPath } from "@/modules/auth/application/navigation";
import { clientIp } from "@/shared/auth/client-ip";
import { SESSION_COOKIE, sessionCookieOptions } from "@/shared/auth/session-cookie";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/**
 * POST /api/auth/login — public by design (no session yet). Opens a session
 * and sets the httpOnly cookie. Every failure, a rate-limit lock included, is
 * the same 401 INVALID_CREDENTIALS (D-043). A temporary password sends the
 * user to «Elige tu contraseña».
 */
export const POST = handleRoute(async (request) => {
  const input = await parseJsonBody(request, LoginSchema);
  const { user, token, expiresAt } = await getContainer().auth.login(input, { ip: clientIp(request.headers) });
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return Response.json({ user, redirectTo: postLoginPath(user, input.next) });
});
