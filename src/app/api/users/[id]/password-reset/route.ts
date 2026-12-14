import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { NO_STORE, handleRoute, parseIdParam } from "@/shared/http";

/**
 * POST /api/users/[id]/password-reset — a new temporary password, shown once
 * in this no-store response; the user must change it and their sessions close
 * (administrators, D-043).
 */
export const POST = handleRoute(async (_request, { params }: RouteContext<"/api/users/[id]/password-reset">) => {
  const actor = await requirePermission("users.manage");
  const id = parseIdParam((await params).id, "El usuario no existe.");
  return Response.json(await getContainer().users.resetPassword(id, actor), NO_STORE);
});
