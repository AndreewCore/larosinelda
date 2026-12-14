import { requireUser } from "@/shared/auth/dal";
import { handleRoute } from "@/shared/http";

/** GET /api/auth/session — the current user (with `mustChangePassword`), or 401 without a valid session. */
export const GET = handleRoute(async () => {
  const user = await requireUser({ allowPendingPasswordChange: true });
  return Response.json({ user });
});
