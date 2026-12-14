import { UpdateUserSchema } from "@/modules/auth/application/users.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { NO_STORE, handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/**
 * PATCH /api/users/[id] — name, role, deactivate or reactivate (administrators,
 * D-043). Safeguards: nobody deactivates themselves or changes their own role,
 * and an active administrator always remains (409).
 */
export const PATCH = handleRoute(async (request, { params }: RouteContext<"/api/users/[id]">) => {
  const actor = await requirePermission("users.manage");
  const id = parseIdParam((await params).id, "El usuario no existe.");
  const input = await parseJsonBody(request, UpdateUserSchema);
  return Response.json({ user: await getContainer().users.update(id, input, actor) }, NO_STORE);
});
