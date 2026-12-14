import { homeFor } from "@/modules/auth/application/navigation";
import { ChangePasswordSchema } from "@/modules/auth/application/users.dto";
import { readSessionToken, requireUser } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { AuthenticationError } from "@/shared/errors";
import { NO_STORE, handleRoute, parseJsonBody } from "@/shared/http";

/**
 * PUT /api/account/password — the signed-in user replaces their own password
 * (any role, D-043). Open to a temporary password, since replacing it is the
 * point; the user's other sessions are closed and this one stays.
 */
export const PUT = handleRoute(async (request) => {
  const user = await requireUser({ allowPendingPasswordChange: true });
  const token = await readSessionToken();
  if (!token) throw new AuthenticationError();
  const input = await parseJsonBody(request, ChangePasswordSchema);
  await getContainer().users.changeOwnPassword(user, token, input);
  return Response.json({ redirectTo: homeFor(user.role) }, NO_STORE);
});
